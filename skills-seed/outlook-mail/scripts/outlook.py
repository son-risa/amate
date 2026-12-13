#!/usr/bin/env python3
"""Outlook mail helper over Microsoft Graph: reads mail, writes drafts, and sends a draft.

Usage (through the AMATE mail broker, session from $MAIL_BROKER_TOKEN_GRAPH_MICROSOFT_COM):
  outlook.py unread [--days 7] [--limit 25]
  outlook.py inbox [--days 7] [--limit 25]
  outlook.py read MESSAGE_ID
  outlook.py thread CONVERSATION_ID
  outlook.py draft --to ADDR [--to ADDR] [--cc ADDR] --subject TEXT --body-file PATH
  outlook.py reply MESSAGE_ID [--all] --body-file PATH
  outlook.py update-draft DRAFT_ID --body-file PATH [--subject TEXT]
  outlook.py send DRAFT_ID
"""

import argparse
import json
import os
import subprocess
import sys
import urllib.parse
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo

API = "https://graph.microsoft.com/v1.0/me"
EVENT_FIELDS = "id,subject,start,end,isAllDay,location,showAs,organizer,attendees,webLink,responseStatus,isOrganizer,isCancelled"
EVENT_PAGE = 100
EVENT_PAGES = 10
INVITATION_PAGES = 10
FIELDS = "id,conversationId,subject,from,toRecipients,ccRecipients,receivedDateTime,bodyPreview,webLink,isDraft"


def call(path: str, query: dict | None = None, prefer: str | None = None, method: str = "GET", body: dict | None = None):
    url = API + (f"/{path}" if path else "") + (
        f"?{urllib.parse.urlencode(query, quote_via=urllib.parse.quote)}" if query else ""
    )
    tok = os.environ.get("MAIL_BROKER_TOKEN_GRAPH_MICROSOFT_COM", "")
    base = os.environ.get("AGENT_API_URL", "").rstrip("/")
    if not tok or not base:
        sys.exit("no Microsoft mail session: ask the user to connect Microsoft")
    request = {"method": method, "url": url}
    if body is not None:
        request["body"] = json.dumps(body)
    if prefer:
        request["prefer"] = prefer
    cmd = [
        "curl", "-sS", "--max-time", "60", "-X", "POST",
        "-H", f"x-agent-capability: {tok}", "-H", "content-type: application/json",
        "--data", json.dumps(request), "-w", "\n%{http_code}", f"{base}/v1/mail/broker",
    ]
    res = subprocess.run(cmd, capture_output=True, text=True)
    if res.returncode != 0:
        sys.exit(f"mail broker unreachable on {path}: {res.stderr.strip()[:500]}")
    text, _, status = res.stdout.rpartition("\n")
    if not status.startswith("2"):
        sys.exit(f"mail broker {status} on {method} {path}: {text[:500]}")
    try:
        envelope = json.loads(text)
    except ValueError:
        sys.exit(f"mail broker {status} on {path}: non-json response: {text[:500]}")
    upstream = str(envelope.get("status", ""))
    content = envelope.get("body") or ""
    if not upstream.startswith("2"):
        sys.exit(f"graph {upstream} on {path}: {content[:500]}")
    try:
        return json.loads(content) if content else {}
    except ValueError:
        sys.exit(f"graph {upstream} on {path}: non-json response: {content[:500]}")


def person(r: dict | None) -> dict:
    a = (r or {}).get("emailAddress") or {}
    return {"name": a.get("name", ""), "address": a.get("address", "")}


def summary(m: dict) -> dict:
    return {
        "id": m.get("id"),
        "conversationId": m.get("conversationId"),
        "subject": m.get("subject", ""),
        "from": person(m.get("from")),
        "to": [person(r)["address"] for r in m.get("toRecipients") or []],
        "cc": [person(r)["address"] for r in m.get("ccRecipients") or []],
        "receivedAt": m.get("receivedDateTime"),
        "preview": m.get("bodyPreview", ""),
        "webLink": m.get("webLink"),
    }


def me() -> str:
    return (call("", {"$select": "mail,userPrincipalName"}) or {}).get("mail", "").lower()


def listing(days: int, limit: int, unread_only: bool) -> list:
    since = (datetime.now(timezone.utc) - timedelta(days=days)).strftime("%Y-%m-%dT%H:%M:%SZ")
    got = call(
        "mailFolders/inbox/messages",
        {
            "$filter": f"receivedDateTime ge {since}" + (" and isRead eq false" if unread_only else ""),
            "$orderby": "receivedDateTime desc",
            "$top": str(limit),
            "$select": FIELDS,
        },
    )
    return [summary(m) for m in got.get("value", [])]


def read(message_id: str) -> dict:
    m = call(f"messages/{urllib.parse.quote(message_id, safe='')}", {"$select": FIELDS + ",body"}, 'outlook.body-content-type="text"')
    return {**summary(m), "body": (m.get("body") or {}).get("content", "")}


def thread(conversation_id: str) -> dict:
    escaped = conversation_id.replace("'", "''")
    got = call(
        "messages",
        {"$filter": f"conversationId eq '{escaped}'", "$select": FIELDS + ",body", "$top": "50"},
        'outlook.body-content-type="text"',
    )
    messages = sorted(
        (m for m in got.get("value", []) if not m.get("isDraft")), key=lambda m: m.get("receivedDateTime") or ""
    )
    out = [{**summary(m), "body": (m.get("body") or {}).get("content", "")} for m in messages]
    mine = me()
    return {"messages": out, "lastFromMe": bool(out) and out[-1]["from"]["address"].lower() == mine}


def read_body(path: str) -> str:
    text = sys.stdin.read() if path == "-" else open(path, encoding="utf-8").read()
    if not text.strip():
        sys.exit("the draft body is empty")
    return text


def recipients(addrs: list[str] | None) -> list:
    return [{"emailAddress": {"address": a}} for a in addrs or []]


def drafted(m: dict) -> dict:
    return {
        "draftId": m.get("id"),
        "subject": m.get("subject", ""),
        "to": [person(r)["address"] for r in m.get("toRecipients") or []],
        "cc": [person(r)["address"] for r in m.get("ccRecipients") or []],
        "webLink": m.get("webLink"),
    }


def draft(to: list[str], cc: list[str] | None, subject: str, body: str) -> dict:
    m = call(
        "messages",
        method="POST",
        body={
            "subject": subject,
            "body": {"contentType": "Text", "content": body},
            "toRecipients": recipients(to),
            "ccRecipients": recipients(cc),
        },
    )
    return drafted(m)


def reply(message_id: str, body: str, everyone: bool) -> dict:
    action = "createReplyAll" if everyone else "createReply"
    m = call(f"messages/{urllib.parse.quote(message_id, safe='')}/{action}", method="POST", body={"comment": body})
    return drafted(m)


def update_draft(draft_id: str, body: str, subject: str | None) -> dict:
    path = f"messages/{urllib.parse.quote(draft_id, safe='')}"
    if not (call(path, {"$select": "isDraft"}) or {}).get("isDraft"):
        sys.exit(f"{draft_id} is not a draft; only drafts are edited")
    patch: dict = {"body": {"contentType": "Text", "content": body}}
    if subject is not None:
        patch["subject"] = subject
    return drafted(call(path, method="PATCH", body=patch))


def send(draft_id: str) -> dict:
    path = f"messages/{urllib.parse.quote(draft_id, safe='')}"
    m = call(path, {"$select": "id,subject,toRecipients,ccRecipients,isDraft,webLink"})
    if not m.get("isDraft"):
        sys.exit(f"{draft_id} is not a draft; only drafts are sent")
    call(f"{path}/send", method="POST")
    return {**drafted(m), "sent": True}


def quoted(event_id: str) -> str:
    return urllib.parse.quote(event_id, safe="")


def event_summary(e: dict) -> dict:
    return {
        "id": e.get("id"),
        "subject": e.get("subject", ""),
        "start": (e.get("start") or {}).get("dateTime"),
        "end": (e.get("end") or {}).get("dateTime"),
        "isAllDay": e.get("isAllDay", False),
        "location": (e.get("location") or {}).get("displayName", ""),
        "showAs": e.get("showAs"),
        "organizer": person(e.get("organizer"))["address"],
        "attendees": len(e.get("attendees") or []),
        "response": (e.get("responseStatus") or {}).get("response"),
        "isCancelled": e.get("isCancelled", False),
        "webLink": e.get("webLink"),
    }


def calendars() -> list:
    got = call("calendars", {"$select": "id,name,owner,canEdit,isDefaultCalendar"})
    return [
        {
            "id": c.get("id"),
            "name": c.get("name", ""),
            "owner": (c.get("owner") or {}).get("address", ""),
            "canEdit": c.get("canEdit", False),
            "isDefault": c.get("isDefaultCalendar", False),
        }
        for c in got.get("value", [])
    ]


def events(tz: str, start: str | None, days: int, calendar: str | None, declined: bool) -> list:
    zone = ZoneInfo(tz)
    since = (
        datetime.fromisoformat(start).replace(tzinfo=zone)
        if start
        else datetime.now(zone).replace(hour=0, minute=0, second=0, microsecond=0)
    )
    until = since + timedelta(days=days)
    found: list = []
    for page in range(EVENT_PAGES):
        got = call(
            f"calendars/{quoted(calendar)}/calendarView" if calendar else "calendarView",
            {
                "startDateTime": since.isoformat(),
                "endDateTime": until.isoformat(),
                "$orderby": "start/dateTime",
                "$top": str(EVENT_PAGE),
                "$skip": str(page * EVENT_PAGE),
                "$select": EVENT_FIELDS,
            },
            f'outlook.timezone="{tz}"',
        )
        found += got.get("value", [])
        if "@odata.nextLink" not in got:
            break
    else:
        sys.exit(f"more than {EVENT_PAGES * EVENT_PAGE} events in that window: ask for fewer days")
    return [
        event_summary(e)
        for e in found
        if declined or ((e.get("responseStatus") or {}).get("response") != "declined")
    ]


def invitations(days: int, limit: int, tz: str) -> list:
    since = (datetime.now(timezone.utc) - timedelta(days=days)).strftime("%Y-%m-%dT%H:%M:%SZ")
    messages: list = []
    for page in range(INVITATION_PAGES):
        got = call(
            "mailFolders/inbox/messages",
            {
                "$filter": f"receivedDateTime ge {since}",
                "$orderby": "receivedDateTime desc",
                "$top": str(limit),
                "$skip": str(page * limit),
                "$select": FIELDS,
            },
        )
        messages += got.get("value", [])
        if "@odata.nextLink" not in got:
            break
    else:
        sys.exit(f"more than {INVITATION_PAGES * limit} inbox messages in that window: ask for fewer days")
    out = []
    for m in messages:
        if m.get("@odata.type") != "#microsoft.graph.eventMessageRequest":
            continue
        full = call(
            f"messages/{urllib.parse.quote(m['id'], safe='')}",
            {"$expand": "microsoft.graph.eventMessage/event"},
            f'outlook.timezone="{tz}"',
        )
        e = full.get("event") or {}
        response = (e.get("responseStatus") or {}).get("response")
        if (
            full.get("meetingMessageType") != "meetingRequest"
            or e.get("isOrganizer") is not False
            or e.get("isCancelled") is not False
            or e.get("type") != "singleInstance"
            or e.get("responseRequested") is False
            or response not in ("none", "notResponded")
        ):
            continue
        out.append({**summary(full), "eventId": e.get("id"), "event": event_summary(e)})
    return out


def event(event_id: str, tz: str) -> dict:
    e = call(f"events/{quoted(event_id)}", {"$select": EVENT_FIELDS + ",body"}, f'outlook.timezone="{tz}"')
    return {**event_summary(e), "body": (e.get("body") or {}).get("content", "")}


def event_fields(a) -> dict:
    fields: dict = {}
    if a.subject is not None:
        fields["subject"] = a.subject
    for name in ("start", "end"):
        if getattr(a, name) is not None:
            fields[name] = {"dateTime": getattr(a, name), "timeZone": a.tz}
    if a.location is not None:
        fields["location"] = {"displayName": a.location}
    if a.body_file is not None:
        fields["body"] = {"contentType": "Text", "content": read_body(a.body_file)}
    return fields


def add_event(a) -> dict:
    fields = {**event_fields(a), "isAllDay": a.all_day, "showAs": a.show_as}
    return event_summary(call("events", method="POST", body=fields))


def update_event(a) -> dict:
    fields = event_fields(a)
    if not fields:
        sys.exit("nothing to change")
    return event_summary(call(f"events/{quoted(a.event_id)}", method="PATCH", body=fields))


def main() -> None:
    p = argparse.ArgumentParser()
    sub = p.add_subparsers(dest="cmd", required=True)
    for name in ("unread", "inbox"):
        u = sub.add_parser(name)
        u.add_argument("--days", type=int, default=7)
        u.add_argument("--limit", type=int, default=25)
    r = sub.add_parser("read")
    r.add_argument("message_id")
    t = sub.add_parser("thread")
    t.add_argument("conversation_id")
    d = sub.add_parser("draft")
    d.add_argument("--to", action="append", required=True)
    d.add_argument("--cc", action="append")
    d.add_argument("--subject", required=True)
    d.add_argument("--body-file", required=True)
    rp = sub.add_parser("reply")
    rp.add_argument("message_id")
    rp.add_argument("--all", action="store_true")
    rp.add_argument("--body-file", required=True)
    ud = sub.add_parser("update-draft")
    ud.add_argument("draft_id")
    ud.add_argument("--body-file", required=True)
    ud.add_argument("--subject")
    sd = sub.add_parser("send")
    sd.add_argument("draft_id")
    sub.add_parser("calendars")
    ev = sub.add_parser("events")
    ev.add_argument("--tz", required=True)
    ev.add_argument("--from", dest="start")
    ev.add_argument("--days", type=int, default=7)
    ev.add_argument("--calendar")
    ev.add_argument("--declined", action="store_true")
    iv = sub.add_parser("invitations")
    iv.add_argument("--tz", required=True)
    iv.add_argument("--days", type=int, default=14)
    iv.add_argument("--limit", type=int, default=50)
    e1 = sub.add_parser("event")
    e1.add_argument("event_id")
    e1.add_argument("--tz", required=True)
    for name in ("add-event", "update-event"):
        w = sub.add_parser(name)
        if name == "update-event":
            w.add_argument("event_id")
        w.add_argument("--tz", required=True)
        w.add_argument("--subject", required=name == "add-event")
        w.add_argument("--start", required=name == "add-event")
        w.add_argument("--end", required=name == "add-event")
        w.add_argument("--location")
        w.add_argument("--body-file")
        if name == "add-event":
            w.add_argument("--all-day", action="store_true")
            w.add_argument("--show-as", default="busy", choices=["free", "tentative", "busy", "oof", "workingElsewhere"])
    a = p.parse_args()
    if a.cmd in ("unread", "inbox"):
        result = listing(a.days, a.limit, a.cmd == "unread")
    elif a.cmd == "read":
        result = read(a.message_id)
    elif a.cmd == "thread":
        result = thread(a.conversation_id)
    elif a.cmd == "draft":
        result = draft(a.to, a.cc, a.subject, read_body(a.body_file))
    elif a.cmd == "reply":
        result = reply(a.message_id, read_body(a.body_file), a.all)
    elif a.cmd == "update-draft":
        result = update_draft(a.draft_id, read_body(a.body_file), a.subject)
    elif a.cmd == "send":
        result = send(a.draft_id)
    elif a.cmd == "calendars":
        result = calendars()
    elif a.cmd == "events":
        result = events(a.tz, a.start, a.days, a.calendar, a.declined)
    elif a.cmd == "invitations":
        result = invitations(a.days, a.limit, a.tz)
    elif a.cmd == "event":
        result = event(a.event_id, a.tz)
    elif a.cmd == "add-event":
        result = add_event(a)
    else:
        result = update_event(a)
    json.dump(result, sys.stdout, ensure_ascii=False, indent=2)
    print()


if __name__ == "__main__":
    main()
