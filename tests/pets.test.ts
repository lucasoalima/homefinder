import { describe, expect, it } from "vitest";
import { classifyPetPolicy } from "@/domain/pets";

describe("classifyPetPolicy", () => {
  it.each([
    ["Two cats allowed with deposit", "two_cats_allowed"],
    ["Maximum of 2 pets", "two_cats_allowed"],
    ["Pet friendly landlord", "pet_friendly_unconfirmed"],
    ["Pets considered", "pet_friendly_unconfirmed"],
    ["Cats allowed, no dogs", "pet_friendly_unconfirmed"],
    ["No pets except cats", "pet_friendly_unconfirmed"],
    ["Strictly no pets", "prohibited"],
    ["Sorry, pets are not permitted", "prohibited"],
    ["No cats please", "prohibited"],
    ["Bright apartment near the DART", "not_stated"],
  ])("%s -> %s", (text, expected) => {
    expect(classifyPetPolicy(text).policy).toBe(expected);
  });

  it("não trata ausência de menção como proibição", () => {
    expect(classifyPetPolicy("").policy).toBe("not_stated");
    expect(classifyPetPolicy(null).policy).toBe("not_stated");
  });

  it("guarda o trecho como evidência", () => {
    const r = classifyPetPolicy("Lovely flat. Strictly no pets. Available now.");
    expect(r.evidence).toContain("no pets");
  });
});
