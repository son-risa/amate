import assert from "node:assert/strict";
import test from "node:test";
import { seededAppPage } from "./seeded-app-page.ts";

const start = new Date();
start.setHours(10, 0, 0, 0);
const person = (name: string, responseStatus: string) => ({ name, email: `${name}@example.com`, responseStatus });
const page = await seededAppPage("calendar", "en-US", {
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

test("the calendar app speaks English when its frame is English", () => {
  assert.equal(page.title, "Calendar");
  page.querySelector<HTMLElement>(".cal-event")!.click();
  const day = start.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" });
  for (const words of [day, "Today", "All day", "(No title)", "2 guests", "1 yes, 1 awaiting"])
    assert.ok(page.body.textContent!.includes(words), words);
});
