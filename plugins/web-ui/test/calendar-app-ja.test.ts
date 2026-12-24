import assert from "node:assert/strict";
import test from "node:test";
import { seededAppPage } from "./seeded-app-page.ts";

const start = new Date();
start.setHours(10, 0, 0, 0);
const person = (name: string, responseStatus: string) => ({ name, email: `${name}@example.com`, responseStatus });
const page = await seededAppPage("calendar", "ja", {
  calendars: [],
  events: [
    {
      id: "1",
      calendarId: "c",
      title: "",
      start: start.toISOString(),
      end: new Date(start.getTime() + 3_600_000).toISOString(),
      allDay: false,
      attendees: [person("1", "accepted"), person("2", "needsAction")],
    },
  ],
});

test("the calendar app speaks Japanese when its frame is Japanese, dates and guest counts included", () => {
  assert.equal(page.title, "予定表");
  page.querySelector<HTMLElement>(".cal-event")!.click();
  for (const words of ["今日", "終日", "曜日", "（題なし）", "ゲスト 2 人", "参加 1、返事待ち 1"])
    assert.ok(page.body.textContent!.includes(words), words);
  assert.doesNotMatch(page.body.textContent!, /[A-Za-z]{4,}/);
});
