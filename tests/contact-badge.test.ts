import { describe, expect, it } from "vitest";
import { contactTone } from "@/components/Badges";

describe("cor da situação do contato", () => {
  it.each([
    ["not_contacted", "none", "pending"], ["draft_ready", "none", "pending"],
    ["email_sent", "none", "sent"], ["awaiting_reply", "favorite", "sent"], ["viewing_scheduled", "none", "sent"],
    ["discarded", "none", "discarded"], ["application_unviable", "none", "discarded"], ["email_sent", "discarded", "discarded"],
  ])("%s / %s → %s", (c, u, tone) => expect(contactTone(c, u)).toBe(tone));
});
