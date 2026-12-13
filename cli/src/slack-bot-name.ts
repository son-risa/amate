export function slackBotDisplayName(name: string): string {
  return name.replace(/[^A-Za-z0-9 ._-]+/g, "-").replace(/^[-. ]+|[-. ]+$/g, "") || "bot";
}
