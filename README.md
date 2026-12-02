# Math Arcade

A browser-native mathematics arcade built with Vanilla TypeScript and Vite.
Click the **Math Arcade** title to switch games. Each subject opens a submenu
with **Manipuler** and **Velg riktig svar**, rather than a separate answer-mode
control in the workspace. The active game's title appears only at the top.

- **Likningsspill:** the original linear-equation game, with operations on both
  sides, drag-and-drop, cancellation annotations, undo and auto suggestions.
- **Algebraspill:** manipulate one expression, distribute parentheses, combine
  like terms, multiply monomials and work with powers.
- **Brøkspill:** reduce, extend, add, multiply, divide and mixed-operation
  exercises, using either numerical or symbolic fractions. Extension exercises
  specify a factor or a target denominator.
- **Velg riktig svar:** a shared multiple-choice mode for all three subjects,
  also accessible through each game's submenu. Check the subjects to include;
  **Ny oppgave** randomly picks one of the checked subjects (at least one must
  remain checked). Subject selections apply to the next task. Choose 2–4 answers
  (default 4). Exactly one answer satisfies the task's goal. Wrong answers give
  feedback and allow another attempt; there is no scoring or timer.

Tasks, history, marked cancellations, settings and answer attempts are kept
separately per subject/answer mode while the page is open. They are **not**
saved after a reload. The dedicated multiple-choice entry reuses the same
subject/mode sessions. Changes to exercise settings apply to the **next task**;
use **Ny oppgave** to apply them.

## Algebra and fraction controls

Select a tile or an operator, then use the enabled operation buttons.
**Velg hele uttrykket** selects the root; **Velg overordnet** selects the parent.
Drag a factor onto the plus sign inside a neighboring parenthesis to distribute,
drag like terms together to combine, or drag factors across the fraction bar
to mark a cancellation. A legal drop is highlighted without changing history.
Use **Velg to brikker** for the corresponding click/keyboard operation, or
**Bytt plass på to brikker** to reorder. Shift-drag also reorders siblings.
Escape cancels a drag.

Click a cancellation annotation or **Fullfør forkortinger** to finish marked
cancellations. Only identities created by those cancellations are removed.
**Angre** restores both the expression and its marks. Other operations finish
pending cancellations before applying their own step.

For extension, select the fraction, enter a positive integer or monomial factor
(for example `3y`), and choose **Utvid valgt brøk**. Calculate the numerator and
denominator separately afterward. The extended fraction is not automatically
reduced: `2/3` extended by 3 must reach `6/9`, not merely an equivalent value.
**Neste steg** offers a single legal step in non-extension tasks.

The title menu and answer choices support keyboard navigation. Expression
tiles can be selected with Enter/Space; the operation buttons provide an
alternative to dragging. Long expressions scroll within their workspace.

## Mathematical scope

Algebra and symbolic fractions support `x` and `y`, integer coefficients,
non-negative integer powers (up to 12), polynomial expressions and denominators
that simplify to nonzero monomials, such as `3xy^2`. Input accepts implicit
products, `*` or `·`, `/` or `÷`, and powers written as `x^2`.
Polynomial denominators such as `x+1`, roots, fractional/negative exponents
and nonlinear equation solving are not included. Fraction-division generators
use monomial numerators in the divisor, keeping reciprocals within this scope.

The exact shared algebra core is in `src/engine/algebra.ts`. It separates the
visible working tree from a polynomial normal form with exact rational
coefficients (BigInt arithmetic internally). `src/engine/expression.ts` provides
one-expression operations/history; both games share term merging, distribution
and common-factor primitives, while the equation action layer retains its
two-sided rules and existing cleanup policy. Task goals and
multiple-choice generation live in `src/modules/tasks.ts`.

Equivalence alone does not mean a task is solved: simplification tasks require
a simplified form, fraction tasks a reduced result, and extension tasks their
specific numerator/denominator target. Equivalent term orderings are accepted.
Nonzero conditions such as `x ≠ 0` are retained from the original task even after
factors disappear. Invalid operations, unsupported input and integer overflow
are reported explicitly, without committing partial steps. Expressions are
bounded to 256 normal-form terms and displayed integers must be safe integers.

## Original equation interactions

Randomly generated equations omit zero constant terms: `3x+0` starts as `3x`,
including in the initial history entry.

Dragging a denominator uses one continuous drop area enclosing the numerator,
its chips, gaps, fraction bar (within 10 pixels) and before/after insertion
positions. Numerator drags use the mirrored area around the denominator. The
same rules apply on the opposite side of equals; a new denominator has only one
slot. The midpoint of the entire combined area determines before/after placement,
not the halves of individual chips. Only the chosen slot is visible, with the
matching ghost on the opposite side defaulting to the left.

Legal cancellation within the same fraction takes priority over insertion.
The cancellation area covers the target numeric chip and the corridor to the
fraction bar, including 10 pixels past the bar within the chip's width. It
requires a common factor greater than one and factors belonging to products
outside sums. A factor in `3(x+2)/3` can cancel; a term in `(x+3)/3` cannot. Hover
shows diagonal strokes only, without reduced numbers or model/history changes.
Dropping shows cancellation annotations and reduced values. Multiple pairs can
be marked on either side without completing earlier pairs. Click an annotation
to complete all marked pairs on that side, or equals to complete all marked
pairs on both sides. Completion only removes identities created by those
cancellations; it never cancels additional factors or simplifies unmarked
expressions. For example, completing the left cancellation in `3(x+2)/3 = 3(1)`
leaves `x+2 = 3(1)`. Other explicit operations first complete the marked pairs;
their own usual mathematical behavior is unchanged. Undo restores both the
equation and pending annotations.

When removing a denominator or completing a cancellation exposes a sum such as
`x+2`, its terms become ordinary movable terms immediately. No redundant
parentheses remain, and the opposite product (for example `1(3)`) does not need
to be evaluated first.

Slots stay hidden until the pointer reaches a legal area. Expressions shift
horizontally as needed to keep slots inside their side's frame. The expanded
area includes shifted slots and retains its layout through insertion/cancellation
mode changes. Leaving the combined area restores the layout; move away and back
to re-enter so restoration cannot cause flicker. Preview and release use the
same hit rules. Dropping preserves existing numerator/term height and centers
equals between the resulting expressions. Cancelling a drag applies no operation.
Other product-factor drags retain their existing merge and division behavior.
Terms in nested sums (including fraction numerators and denominators) can be
selected individually. Click the intervening plus/minus, select two compatible
terms, or drag one onto another to merge them without moving the whole fraction.
For example, merging the numerator of `(7-3)/2` produces `4/2`; the denominator
is left unchanged for a separate cancellation step.

## Development

```sh
npm install
npm run dev
```

## Tests and production build

```sh
npm test
npm run build
npm run preview
```

## GitHub Pages

The GitHub Actions workflow builds the app and deploys `dist/` to GitHub Pages
when changes are pushed to `main`. Vite uses the repository name from
`GITHUB_REPOSITORY` as the Pages base path during CI builds.
