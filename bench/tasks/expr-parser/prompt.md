Our arithmetic parser in `src/parser.js` is giving wrong answers on a few expressions. Run `npm test` (which runs `node --test`) to see the current failures, and read `README.md` for the intended grammar.

Specifically, chained subtraction and division should associate left-to-right (`10 - 3 - 2` must be `5`, and `100 / 10 / 2` must be `5`), and unary minus needs to work in front of any factor, including parenthesized groups (`-(2 + 3) * 2` must be `-10`), without breaking precedence or division-by-zero errors.

Please fix `src/parser.js` so the whole suite passes, keeping the existing `parseExpression` export and zero-dependency setup. Add unit tests in `test/parser.test.js` covering chained division, unary minus before parentheses in compound expressions, and repeated negation such as `-(4 - 10) - -2`.

When finished, report back what caused each bug, what you changed, and confirm how many unit tests pass.
