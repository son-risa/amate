import type { Checkout } from "./review.ts";

const protectedDirectories = new Set(
  ".auto-pilot .claude .codex .cursor .agents .github .gitlab .husky skills skills-seed prompts auto-pilot workflows scripts auth authentication authorization security secrets credentials crypto infra infrastructure deploy deployment migrations terraform helm k8s kubernetes".split(
    " ",
  ),
);
const protectedNames = new Set(
  "codeowners owners owners_aliases maintainers agents.md claude.md gemini.md skill.md copilot-instructions.md .cursorrules .windsurfrules .clinerules package.json package-lock.json npm-shrinkwrap.json pnpm-lock.yaml yarn.lock gemfile gemfile.lock cargo.toml cargo.lock go.mod go.sum pyproject.toml poetry.lock uv.lock makefile justfile .gitattributes .gitmodules .npmrc".split(
    " ",
  ),
);
const LINK_MODES = ["120000", "160000"];

export const protectedPaths = {
  directories: [...protectedDirectories],
  names: [...protectedNames],
  prefixes: ["dockerfile", "compose.", ".env"],
  suffixes: [".tf", ".tfvars"],
  modes: LINK_MODES,
};

function protectedPath(path: string): boolean {
  const segments = path.split("/");
  const name = segments.at(-1)!.toLowerCase();
  return (
    protectedNames.has(name) ||
    protectedPaths.prefixes.some((prefix) => name.startsWith(prefix)) ||
    protectedPaths.suffixes.some((suffix) => name.endsWith(suffix)) ||
    segments.slice(0, -1).some((part) => protectedDirectories.has(part.toLowerCase()))
  );
}

export function heldPaths({ paths, modes }: Pick<Checkout, "paths" | "modes">): string[] {
  const linked = modes.split("\n").some((line) =>
    line
      .split(" ")
      .slice(0, 2)
      .some((mode) => LINK_MODES.includes(mode)),
  );
  return [
    ...(linked ? ["symbolic link or submodule"] : []),
    ...paths.filter(protectedPath).map((path) => `${path}: protected authentication, security or infrastructure path`),
  ];
}
