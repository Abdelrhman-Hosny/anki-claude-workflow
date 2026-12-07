# Question types

Examples here are invented and span several subjects; each subject's `CLAUDE.md` → Card examples
gives its own.

The catalog every new deck's card categories start from (picked while drafting in
`.claude/skills/new-deck/SKILL.md`): a menu, so pick the few types most useful for the source.
Types are classified by **question type**, the cognitive task the front demands, not by Anki note
type. A subject adds its own types in `subjects/<subject>/CLAUDE.md` → Question types; they append
after type 10, numbered from 11.

Some examples are in the older Basic shape (Q front, A back); new cards still follow
`card-rules.md` (every new card is a question Cloze).

## 1. Direct Recall (fact, rule, or quantity)
State a fact/rule/definition from memory. No transformation, no specific example. A definition
card is the exception: it gives one short example of the concept inside the cloze, recalled with
the definition (`card-rules.md` → New cards).

- Q: Define **osmosis**. {{c1::The movement of water across a semipermeable membrane toward the
  higher solute concentration, e.g. a raisin swelling in water}}
- Q: How many base SI units are there?
  A: Seven: metre, kilogram, second, ampere, kelvin, mole, candela.
- Q: How is the past tense formed for a **regular** verb? For an **irregular** one?
  A: Regular: add **-ed** (walk → walked). Irregular: a stored form, often a vowel change
  (sing → sang).

## 2. Enumeration Recall
Reproduce a complete ordered list/paradigm/inventory, not a single fact.

- Q: List the stages of mitosis in order.
  A: Prophase, metaphase, anaphase, telophase.
- Q: Name the three branches of government in a separation-of-powers system.
  A: Legislative, executive, judicial.

## 3. Classify-Identify
Given a concrete instance, identify its category, pattern, or source.

- Q: NaCl
  A: An **ionic** compound: a metal bonded to a non-metal by electron transfer.
- Q: "The Treaty of Versailles"
  A: A peace treaty, 1919, ending the First World War.

(Both fronts are bare forms, which `card-rules.md` → Fronts now forbids; add the task verb.)

## 4. Cloze Rule-Completion
A rule statement with the key term blanked, testing recall of the exact completion.

- Q: At constant temperature, the pressure of a fixed amount of gas is {{c1::inversely
  proportional}} to its volume, e.g. halving the volume doubles the pressure.
- Q: A body stays at rest or in uniform motion unless acted on by a {{c1::net}}
  {{c1::external force}}.
  (Two blanks on `c1` are fine only because together they are one fact.)

## 5. Explain Function
Given a pattern or category name, explain the meaning(s) or function it typically conveys.

- Q: The suffix **-ology**
  A: The study of a field: biology, geology.
- Q: What does a **catalyst** do in a reaction?
  A: Lowers the activation energy, speeding the reaction without being consumed.

## 6. Distinguish-Compare
Contrasts two similar items in one prompt; the learner must discriminate each one's implication.

- Q: **Weather** describes {{c1::short-term atmospheric conditions}}, while **climate**
  describes {{c2::the long-term average of those conditions}}.
  (a contrast: rule-card numbering)
- Q: How do you tell **speed** from **velocity** when both are given in m/s?
  A: Speed has **magnitude only**; velocity has **magnitude and direction**.

## 7. Justify-Why
Explain the underlying reason behind a rule or exception, not just state it.

- Q: Why does ice float on liquid water?
  A: Hydrogen bonds lock ice into an open lattice, so it is less dense than the liquid.
- Q: Why did the printing press spread literacy faster than earlier copying methods?
  A: It cut the cost and time per copy, so books reached far more readers.

## 8. Apply Rule to New Example
Transform a fresh instance by applying a rule, rather than reciting the rule.

- Q: A gas at 2 atm occupies 3 L. At constant temperature, what volume does it occupy at 6 atm?
  A: **1 L** (p₁V₁ = p₂V₂).
- Q: Put into the past tense: **She catches the bus.**
  A: She **caught** the bus.

## 9. Error-Correction
An incorrect instance: identify the mistake, correct it, justify.

- Q: What is wrong with "heavier objects fall faster in a vacuum"? Correct it and give the reason.
  A: In a vacuum all objects fall with the **same acceleration**: gravity's pull scales with mass,
  and so does inertia.

## 10. Contrast with an Earlier Lesson
Sets a new point against an earlier lesson's point it is easily confused with; the learner gives
the deciding difference. Use only where that confusion is likely.

- Q: State what **mitosis** produces, and contrast it with meiosis. {{c1::Two **identical
  diploid** cells, while meiosis produces four **genetically distinct haploid** cells}}
