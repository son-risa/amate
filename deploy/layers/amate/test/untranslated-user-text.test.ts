import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";
import { REPO } from "./route-tables.ts";

const skip = existsSync(join(REPO, "node_modules", "typescript", "package.json"))
  ? false
  : "run `npm ci` first: this gate reads declarations with the TypeScript parser rather than a regex, because a hand-written scan of quotes cannot tell a string from a line comment or a regular expression literal";

const NOT_PROSE = new Map<string, string>([
  ["RUN_SCRIPT", "the shell line that runs a command on an e2b computer; a shell reads it, no person does"],
  ["UNTRUSTED_CONTENT_SANDBOX_CSP", "an iframe sandbox attribute"],
  ["NOW_MS_SQL", "a SQL expression"],
  ["CHATGPT_SCOPE", "an OAuth scope list"],
  ["CLAUDE_SCOPE", "an OAuth scope list"],
  ["BUILD_HINT", "a shell command an operator types"],
  ["FROM_MEETINGS", "a SQL from clause"],
  [
    "PERMISSION_MESSAGE",
    "the Render key permission an operator must add; startup refuses DEPLOY_PROVIDER=render, so no person using AMATE reads it",
  ],
  ["MEETING_ID", "a SQL select column"],
  ["RULES", "a SQL select the decision store extends"],
  ["EXITED_MARK", "a marker the app entrypoint writes to its log and a grep reads back"],
  ["HOLDS_QUOTA", "a SQL where clause the file upload store's queries share"],
  ["DEV_INSTALL", "a shell command a live edit runs before the app's dev script"],
  ["PENDING", "a SQL where clause the delivery store's queries share"],
  ["SHARE_BUTTON", "an empty HTML button element the app shell's share script fills"],
  ["FORWARD_PREFIX", "a marker the Slack text wire carries and the web UI thread view splits on"],
  ["LISTED_SIDE_CHAT", "a SQL where clause the session participant queries share"],
  ["THUMBNAIL_CSP", "the content-security-policy header an app thumbnail is served with"],
  ["THUMBNAIL_FRAME", "the HTML head an app thumbnail's markup is served after"],
  ["PG_NOW_MS", "a SQL expression the file artifact store's queries share"],
  ["STALE", "a SQL condition the surface cache's writes share"],
]);

const FOR_THE_MODEL = new Map<string, string>([
  [
    "OUTSIDE_AUDIENCE_REFUSAL",
    "the refusal an AI tool or the agent API gives when a turn asks for a computer that is closed to conversations with outsiders, read only by the model",
  ],
  ["EMPTY_ENDING_NOTE", "instructions to the model"],
  [
    "FULL_AUTONOMY_NOTE",
    "what an AI tool answers when a Full autonomy turn cannot ask for an approval, read only by the model",
  ],
  ["PUSH_ONLY", "the refusal the credential broker gives the AI for a GitLab write, read only by the model"],
  ["APPROVAL_REFUSED", "the refusal the credential broker gives the AI for a GitLab approval, read only by the model"],
  [
    "ADMIN_PRIVATE_READ",
    "the refusal an agent's capability call reads when an org admin asks it for private content outside the admin's own DM, read only by the model",
  ],
  [
    "PRIVATE_THINGS_ELSEWHERE",
    "the refusal an agent's capability call reads when an org admin changes a person's own things from a closed room, read only by the model",
  ],
  [
    "MAIL_BROKER_SESSION",
    "the mark on a credential line in the model's credential list for a brokered mail connection, read only by the model",
  ],
  ["DEFAULT_PRIORITIZE_INSTRUCTIONS", "the loop triage prompt's default ranking rule, read only by the model"],
  ["DEFAULT_CONSOLIDATE_INSTRUCTIONS", "the loop triage prompt's default grouping rule, read only by the model"],
  ["PROACTIVE_OPENER_PROMPT", "instructions to the model"],
  ["ALREADY_RAN", "the tool result the model reads when an approved call had already started"],
  ["RECENT_NOTICE", "the header of the reduced context handed to the model"],
  ["SAVED_SUMMARY", "the label before the saved summary in the reduced context handed to the model"],
  ["DEFAULT_TOOLS", "part of the line telling a subagent which computer its tools use, read only by the model"],
  [
    "PEER_TASK_BANNER",
    "the banner the record tool puts before a task another conversation handed over, read by the model",
  ],
  [
    "COMPLETION_WAKE",
    "the wake text a parent turn gets when a delegated task finished; the person sees its display text",
  ],
  ["MESSAGE_WAKE", "the wake text a parent turn gets when a subagent sent a message; the person sees its display text"],
  [
    "PEER_WAKE",
    "the wake text a turn gets when another conversation handed it a task; the person sees its display text",
  ],
  [
    "CRON_SCRIPT_TOOL_ONLY",
    "the refusal an API caller gets for sending a cron script; the web UI never sends one, so the agent reads it",
  ],
  ["ANCESTOR_STOP", "the stop reason folded into the [system] note and the subagent wake the model reads"],
  ["USER_STOP_ALL", "the stop reason folded into the [system] note the model reads when a person stopped the tree"],
  ["GOAL_STEP_BACK_PROMPT", "the goal governor's step-back prompt, injected for the model to read"],
  ["UNAVAILABLE_IMAGE_TEXT", "a placeholder in the transcript replayed to the model when an image cannot be loaded"],
  ["OMITTED_IMAGE_TEXT", "a placeholder in the transcript replayed to the model for an image left out"],
  ["AGENT_OPENED_TEXT", "a line in the transcript replayed to the model for a conversation the agent opened"],
  ["HANDOFF_INSTRUCTION", "instructions to the model about the hand-off skill"],
  ["ENVELOPE_PREFIX", "a marker the model reads, not a person"],
  ["TRUNCATED_NOTICE", "a note in tool output the model reads"],
  ["MIRROR_CONTEXT_NOTE", "context handed to the model, not text a person reads"],
  ["PRIVATE_CONTINUATION_INSTRUCTION", "instructions to the model for an external Slack audience"],
  ["CLIENT_TOOL_TIMEOUT_TEXT", "a tool result the model reads when a page tool times out"],
  [
    "IN_READER_LANGUAGE",
    "part of tool parameter descriptions, the agent API catalog and the keychain manifest the model reads, asking it to write what a person sees in that reader's language",
  ],
  ["FOUR_WORDS", "the length limit in a tool parameter description the model reads"],
  [
    "EXTERNAL_ROLE_BY_GRANT",
    "the admin users route's refusal to the agent token, sent only when a capability is present, a tool result the model reads",
  ],
  [
    "TEAMMATE_BY_OFFBOARD",
    "the admin users route's refusal to the agent token, sent only when a capability is present, a tool result the model reads",
  ],
  [
    "ADD_TO_SLACK_HINT",
    "the hint appended to the card tool's error when QM is not in Slack yet, a tool result the model reads",
  ],
  ["IMPERSONATE", "the admin route's refusal to the agent token, a tool result the model reads"],
  ["MCP_SERVERS", "the admin route's refusal to the agent token, a tool result the model reads"],
  ["CUSTOM_PROVIDERS", "the admin route's refusal to the agent token, a tool result the model reads"],
  ["MEETING_NOTE", "instructions to the model in a meeting conversation's header"],
  ["NO_FILES", "the attach and send tools' refusal on a surface that carries no files, a tool result the model reads"],
  ["MAIN_CHAT_CLEARED", "the event the model reads where a person cleared their main chat"],
  ["UNRECORDED_OUTCOME", "the end of an interrupted call's tool result, read by the model"],
  ["ACT_ON_CONVERSATION_NOW", "instructions to the model in a wake envelope"],
  ["NOT_AN_ORDER", "a line of a wake envelope telling the model the wake orders nothing"],
  ["SHARED_MEETING", "instructions to the model in a shared meeting conversation's header"],
  [
    "UNATTESTABLE_ACTOR_FIX",
    "the fix appended to the broker's invalid_actor refusal, an MCP or memory provider tool error and the agent memory route's problem detail, all read by the model",
  ],
  [
    "DOCUMENTS_DROPPED_RETRY_NOTE",
    "a system line handed to the model when a request is retried without its inline attachments",
  ],
  [
    "GOAL_SWARM_HELD_NOTE",
    "a note appended to a tool result telling the model to end its reply when its swarm is paused",
  ],
  [
    "BOT_REQUESTER_APPROVAL_NOTE",
    "the approvalUnavailable note handed to the agent of a bot-requested turn, appended to the tool result the model reads when a step needs approval",
  ],
  [
    "RESTARTED_MESSAGE",
    "the error a command on a Render computer ends with when the computer was restarted underneath it, a tool result telling the model to check before running it again",
  ],
  [
    "DELETED_MESSAGE",
    "the error a command on a Render computer ends with when the computer was deleted, a tool result the model reads",
  ],
  [
    "STOPPED_MESSAGE",
    "the error a command on a stopped Render computer ends with, a tool result telling the model when the computer comes back",
  ],
  [
    "PERSON_REQUIRED",
    "the human_consent_required refusal sent when no person is at the keyboard, so the caller is a cron, bot, job or script turn and the model reads it, told to ask the person",
  ],
  [
    "BOT_WORK_PERSON_CREDENTIAL",
    "the keychain and secret drop refusal to work a Slack bot started, a tool result the model reads, told to ask from its own conversation",
  ],
  [
    "GUEST_CHAT_DENIAL",
    "the external tool denial while guests are in a generic chat, a tool result telling the model what to say to the requester",
  ],
  [
    "PRIVATE_CONTINUATION_DENIAL",
    "the external tool denial that tells the model to continue in the requester's DM with the continue-private marker",
  ],
  ["DONE_REPORT", "the last line of a loop ship or item action prompt, asking the model for a fenced json report"],
  [
    "PERSONAS_HINT",
    "the persona note forTurn puts in the turn's prompt when no persona is pinned, read only by the model",
  ],
  [
    "PERSONA_DELETED",
    "the persona note forTurn puts in the turn's prompt when the conversation's persona was deleted, read only by the model",
  ],
  [
    "AMBIENT_REACH_REFUSAL",
    "the sessions tool's refusal to reach another unprompted wake's helper, a tool result the model reads",
  ],
  ["HIDDEN_PARENT", "the sessions tool's answer to bot work reading its hidden parent, a tool result the model reads"],
  [
    "UNPARKED_NOTE",
    "the note appended to a cut tool output that was not parked, telling the model to rerun the call narrower",
  ],
  ["NON_WEB_PATHS", "part of the generic chat surface's link syntax prompt hint, read only by the model"],
  ["BRAIN_ABOUT", "part of the first brain recall tool's description, read only by the model"],
  ["ROOM_BRAIN_ABOUT", "part of a room brain recall tool's description, read only by the model"],
  ["EXTRACTION_JSON_FORMAT_LINE", "a line of the memory extraction prompt, read only by the model"],
  [
    "SIGN_OFF_PENDING",
    "the control service's answer while its approval card waits on the person, a tool result the model reads",
  ],
  [
    "JOB_ONLY_REFUSAL",
    "the sandbox resources refusal for a job-only computer, a tool result the model reads; /v1/admin/sandboxes can also return it as its message, but no screen, cli, desktop, or skill calls that route, so a person sees it only by calling the API directly",
  ],
  [
    "SIGN_IN_AGAIN",
    "the fix the emoji uploader's error tells the agent: /v1/emoji and /v1/emoji/session refuse a caller without an agent capability token, so only the agent reads it, and it asks the agent to have the person sign in and to call PUT /v1/emoji/session",
  ],
  [
    "ROSTER_SECTION",
    "the label of the turn prompt's roster block, which the environment labels match against, read only by the model",
  ],
  [
    "ACTS_AS_CREATOR_REFUSAL",
    "the sandbox resources refusal for a computer that acts as its creator, a tool result the model reads; like JOB_ONLY_REFUSAL, /v1/admin/sandboxes can also return it as its message, but no screen, cli, desktop, or skill calls that route",
  ],
  [
    "INTERNAL_ONLY_REFUSAL",
    "the refusal the model reads when it uses a members-only computer for someone who is not a member, read only by the model",
  ],
  [
    "INTERNAL_ONLY_PLACEMENT_REFUSAL",
    "the refusal the model reads when it picks a members-only computer as a default, background-job or swarm computer, read only by the model",
  ],
  [
    "MEETINGS_DISABLED",
    "the meetings routes' refusal; the agent API's meeting search hands it to the model as a tool result, and the other routes that return it serve only the Mac meeting recorder, which the fork does not ship, so no screen, cli, or skill shows it; the web UI dictionary holds the sentence should serverText meet it",
  ],
]);

const TRANSLATED_WHERE_SHOWN = new Map<string, string>([
  [
    "RULES_NOTE",
    "the note under the decision rules heading; the admin pages look every text node they draw up in i18n-ja.ts",
  ],
  ["FASTLANE", "why an ambient judgment was skipped; the admin pages look every text node they draw up in i18n-ja.ts"],
  ["INVALID_WATCH_IDS", "the refusal of a watch request; the web UI looks it up with serverText"],
  [
    "OWNER_GONE",
    "the note a skipped or refused cron run records; the web UI cron run history looks it up with serverText",
  ],
  [
    "MEMBERSHIP_SKIP_NOTE",
    "the note a skipped or refused cron run records; the web UI cron run history looks it up with serverText",
  ],
  [
    "UNKNOWN_HOME_SKIP_NOTE",
    "the note a skipped or refused cron run records; the web UI cron run history looks it up with serverText",
  ],
  [
    "SECURITY_QUARANTINE_REFUSAL_TEXT",
    "kept as upstream wrote it because upstream's test/run-result-delivery.test.ts names it; no production path reads it, and standaloneFailureText in plugins/chassis/src/failure-copy.ts looks the same sentence up with t() where Slack shows it",
  ],
  ["MESSAGE_DISPLAY", "the wake line a parent turn shows; the web UI looks it up with serverText where it shows it"],
  ["PEER_DISPLAY", "the wake line a handed-over task shows; the web UI looks it up with serverText where it shows it"],
  [
    "INBOX_PLAYBOOK",
    "the stored playbook of an inbox loop; the web UI looks it up with serverText for inbox loops only",
  ],
  [
    "SHARED_SKILL_REFUSAL",
    "the shared skill refusal; the web UI looks up the surface route's message with serverText, and the control service hands it to the model",
  ],
  [
    "SESSIONS_LOCKED",
    "the scoped admin routes' refusal while a scope's sessions are locked; the admin localizer and serverText look up the message where they show it",
  ],
  [
    "UNINVITED_ROLE_HOLDER",
    "the admin users route's conflict for an address that holds a role without an invite; the admin localizer looks up the message where it shows it",
  ],
  [
    "ROOM_ROSTER_SKIP_NOTE",
    "the note a skipped or refused cron run records; the web UI cron run history looks it up with serverText",
  ],
  [
    "DISCORD_LINKS_LIVE_IN_DISCORD_SETTINGS",
    "the admin principal links route's refusal for a Discord identity; the admin localizer looks up the message where it shows it",
  ],
  [
    "TOKEN_REJECTED",
    "the Discord gateway's stop reason, stored as the connection's error and shown as lastError on the admin Discord page, where the admin localizer looks it up",
  ],
  ["MICROPHONE_DENIED", "the voice error the composer's notice looks up with serverText where it shows it"],
  ["NO_SPEECH", "the dictation error the composer's notice looks up with serverText where it shows it"],
  ["ENDED", "the voice call's closing status the composer's notice looks up with serverText where it shows it"],
  ["EXPIRED", "the voice call's closing status the composer's notice looks up with serverText where it shows it"],
  [
    "ICON_HINT",
    "the apps and personas routes' invalid icon message; the web UI's core fetch looks up every error message with serverText, and the web UI dictionary holds this sentence",
  ],
]);

const BAKED_IN_TODAY = 27;

function sources(): string[] {
  return execFileSync("git", ["ls-files", "plugins", "src"], { cwd: REPO, encoding: "utf8" })
    .split("\n")
    .filter((name) => name.endsWith(".ts") && !name.includes("i18n-ja") && !name.includes("/test/"));
}

function looksLikeProse(text: string): boolean {
  return text.length >= 20 && /\s/.test(text) && /[a-z]{3}\s+[a-z]{2}/i.test(text);
}

function bakedProse(source: string, name: string): { name: string; line: number }[] {
  const tree = ts.createSourceFile(name, source, ts.ScriptTarget.Latest, true);
  const found: { name: string; line: number }[] = [];
  for (const statement of tree.statements) {
    if (!ts.isVariableStatement(statement)) continue;
    for (const declaration of statement.declarationList.declarations) {
      const initializer = declaration.initializer;
      if (!initializer || !ts.isStringLiteral(initializer)) continue;
      if (!ts.isIdentifier(declaration.name)) continue;
      const constant = declaration.name.text;
      if (!/^[A-Z][A-Z0-9_]{3,}$/.test(constant)) continue;
      if (!looksLikeProse(initializer.text)) continue;
      if (NOT_PROSE.has(constant) || FOR_THE_MODEL.has(constant) || TRANSLATED_WHERE_SHOWN.has(constant)) continue;
      found.push({ name: constant, line: tree.getLineAndCharacterOfPosition(declaration.getStart(tree)).line + 1 });
    }
  }
  return found;
}

test(
  "prose a person reads is not baked into a module-level constant, where no translation can reach it",
  { skip },
  () => {
    const names = sources();
    assert.ok(names.length > 0, "git ls-files found no sources; the walk has lost them");
    const baked = names.flatMap((name) =>
      bakedProse(readFileSync(join(REPO, name), "utf8"), name).map((hit) => `${name}:${hit.line} ${hit.name}`),
    );
    assert.ok(
      baked.length <= BAKED_IN_TODAY,
      `${baked.length} constants hold prose a person reads, up from the floor of ${BAKED_IN_TODAY}. A module-level string literal is fixed when the file loads, so translator() can never reach it and the reader sees English whichever language they asked for. Its twin gate forbids the opposite shape (t() called at module load); together they say a translation is looked up where the text is used. Move the new one to where it is used and look it up there, or name it in NOT_PROSE or FOR_THE_MODEL with the reason it is neither, or in TRANSLATED_WHERE_SHOWN with where the UI looks it up. Do not raise this floor to make a run green.\n${baked.join("\n")}`,
    );
    assert.equal(
      baked.length,
      BAKED_IN_TODAY,
      `the floor says ${BAKED_IN_TODAY} but the walk found ${baked.length}. Lower the floor in the same commit that translates one, so the number keeps meaning "still untranslated" rather than drifting into a number nobody reads.\n${baked.join("\n")}`,
    );
  },
);

test("every exemption is load-bearing: drop it and the walk counts one more", { skip }, () => {
  const names = sources();
  const exempt = new Map([...NOT_PROSE, ...FOR_THE_MODEL, ...TRANSLATED_WHERE_SHOWN]);
  const idle: string[] = [];
  for (const constant of exempt.keys()) {
    let carries = false;
    for (const name of names) {
      const tree = ts.createSourceFile(name, readFileSync(join(REPO, name), "utf8"), ts.ScriptTarget.Latest, true);
      for (const statement of tree.statements) {
        if (!ts.isVariableStatement(statement)) continue;
        for (const declaration of statement.declarationList.declarations) {
          if (!ts.isIdentifier(declaration.name) || declaration.name.text !== constant) continue;
          const initializer = declaration.initializer;
          if (initializer && ts.isStringLiteral(initializer) && looksLikeProse(initializer.text)) carries = true;
        }
      }
    }
    if (!carries) idle.push(constant);
  }
  assert.deepEqual(
    idle,
    [],
    "an exemption holds a constant the prose walk would not have counted anyway, so dropping it changes nothing and the reader cannot tell whether the constant was judged or merely listed. An exemption that does not bite is the same shape as a control that does not bite: it reads as coverage and is not. Drop these, or widen looksLikeProse until they are the reason the walk stays quiet",
  );
});

test(
  "the exemption tables name a reason for every constant they hold, and hold none that has left the tree",
  { skip },
  () => {
    const text = sources()
      .map((name) => readFileSync(join(REPO, name), "utf8"))
      .join("\n");
    const missing = [...NOT_PROSE.keys(), ...FOR_THE_MODEL.keys(), ...TRANSLATED_WHERE_SHOWN.keys()].filter(
      (constant) => !new RegExp(`\\bconst ${constant}\\b`).test(text),
    );
    assert.deepEqual(
      missing,
      [],
      "an exemption names a constant that no longer exists, so the table is carrying a reason for nothing and the next reader cannot tell whether it was translated or deleted",
    );
    const blank = [...NOT_PROSE.entries(), ...FOR_THE_MODEL.entries(), ...TRANSLATED_WHERE_SHOWN.entries()].filter(
      ([, why]) => why.trim().length < 5,
    );
    assert.deepEqual(
      blank,
      [],
      "an exemption has no reason, so it is indistinguishable from a constant nobody looked at",
    );
  },
);
