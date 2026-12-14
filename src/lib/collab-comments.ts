export interface CommentTextSegment {
  type: "text" | "mention";
  value: string;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function normalizeMemberNames(memberNames: string[]): string[] {
  const unique = new Set<string>();
  for (const rawName of memberNames) {
    const trimmed = rawName.trim();
    if (trimmed.length > 0) {
      unique.add(trimmed);
    }
  }
  return Array.from(unique).sort((a, b) => b.length - a.length);
}

/**
 * Splits plain comment text into safe text/mention segments without interpreting HTML.
 */
export function parseCommentTextSegments(
  content: string,
  memberNames: string[],
): CommentTextSegment[] {
  if (!content) {
    return [];
  }

  const names = normalizeMemberNames(memberNames);
  if (names.length === 0) {
    return [{ type: "text", value: content }];
  }

  const alternation = names.map(escapeRegExp).join("|");
  // Match @MemberName when preceded by start of string or whitespace/punctuation,
  // and followed by end, whitespace, or common punctuation.
  const pattern = new RegExp(
    `(^|[\\s(（\\[「『,，.。!！?？:：;；/])(@(?:${alternation}))(?=$|[\\s)）\\]」』,，.。!！?？:：;；/])`,
    "g",
  );

  const segments: CommentTextSegment[] = [];
  let cursor = 0;

  for (const match of content.matchAll(pattern)) {
    const fullMatchIndex = match.index ?? 0;
    const prefix = match[1] ?? "";
    const mentionToken = match[2] ?? "";
    const mentionStart = fullMatchIndex + prefix.length;

    if (mentionStart > cursor) {
      segments.push({
        type: "text",
        value: content.slice(cursor, mentionStart),
      });
    }

    segments.push({
      type: "mention",
      value: mentionToken,
    });

    cursor = mentionStart + mentionToken.length;
  }

  if (cursor < content.length) {
    segments.push({
      type: "text",
      value: content.slice(cursor),
    });
  }

  return segments;
}

/**
 * Resolves unique trip member userIds mentioned via `@name` in plain comment text.
 */
export function extractMentionedUserIds(
  content: string,
  members: Array<{ userId: string; name: string }>,
): string[] {
  const segments = parseCommentTextSegments(
    content,
    members.map((m) => m.name),
  );
  const mentionedNames = new Set(
    segments
      .filter((seg) => seg.type === "mention")
      .map((seg) => seg.value.slice(1).trim()),
  );

  const ids = new Set<string>();
  for (const member of members) {
    if (mentionedNames.has(member.name.trim())) {
      ids.add(member.userId);
    }
  }
  return Array.from(ids);
}
