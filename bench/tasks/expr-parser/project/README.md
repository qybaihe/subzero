# arith-parser

A tiny zero-dependency arithmetic expression parser for Node.js (ESM).

## Usage

```js
import { parseExpression } from './src/parser.js';

console.log(parseExpression('2 * (3 + 4)')); // 14
```

## Supported syntax

- Non-negative decimal literals (`42`, `3.14`, `.5`)
- Binary operators `+`, `-`, `*`, `/` (left-associative; `*` and `/` bind tighter than `+` and `-`)
- Unary minus (`-x`), which binds tighter than `*` and `/` and may precede numbers or parenthesized expressions
- Parentheses for grouping
- Arbitrary whitespace between tokens

Malformed expressions throw `SyntaxError`. Division by zero throws `RangeError`.

## Running unit tests

```sh
npm test
```
