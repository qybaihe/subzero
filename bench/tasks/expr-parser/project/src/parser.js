// Recursive-descent parser for arithmetic expressions.
// Grammar:
//   expression := term (('+' | '-') term)*
//   term       := factor (('*' | '/') factor)*
//   factor     := '-' factor | number | '(' expression ')'

export function parseExpression(source) {
  if (typeof source !== 'string') {
    throw new TypeError('Expression must be a string');
  }

  let pos = 0;

  function skipWhitespace() {
    while (pos < source.length && /\s/.test(source[pos])) {
      pos++;
    }
  }

  function peek() {
    skipWhitespace();
    return pos < source.length ? source[pos] : undefined;
  }

  function match(ch) {
    if (peek() === ch) {
      pos++;
      return true;
    }
    return false;
  }

  function readNumber() {
    skipWhitespace();
    const start = pos;
    let sawDigit = false;

    while (pos < source.length && source[pos] >= '0' && source[pos] <= '9') {
      pos++;
      sawDigit = true;
    }

    if (source[pos] === '.') {
      pos++;
      while (pos < source.length && source[pos] >= '0' && source[pos] <= '9') {
        pos++;
        sawDigit = true;
      }
    }

    if (!sawDigit) {
      throw new SyntaxError(`Expected number at position ${start}`);
    }

    return Number(source.slice(start, pos));
  }

  function readFactor() {
    if (match('-')) {
      return -readNumber();
    }

    if (match('(')) {
      const value = readExpr();
      if (!match(')')) {
        throw new SyntaxError(`Expected ')' at position ${pos}`);
      }
      return value;
    }

    return readNumber();
  }

  function readTerm() {
    const left = readFactor();

    if (match('*')) {
      return left * readTerm();
    }

    if (match('/')) {
      const right = readTerm();
      if (right === 0) {
        throw new RangeError('Division by zero');
      }
      return left / right;
    }

    return left;
  }

  function readExpr() {
    const left = readTerm();

    if (match('+')) {
      return left + readExpr();
    }

    if (match('-')) {
      return left - readExpr();
    }

    return left;
  }

  const result = readExpr();
  skipWhitespace();

  if (pos < source.length) {
    throw new SyntaxError(`Unexpected character '${source[pos]}' at position ${pos}`);
  }

  return result;
}
