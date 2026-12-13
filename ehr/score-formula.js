// Numeric expressions only. The parser sees a fixed set of item values, never chart objects or JS globals.
const operations = {
  '||': [1, (a, b) => Number(Boolean(a || b))], '&&': [2, (a, b) => Number(Boolean(a && b))],
  '==': [3, (a, b) => Number(a === b)], '!=': [3, (a, b) => Number(a !== b)],
  '<': [4, (a, b) => Number(a < b)], '>': [4, (a, b) => Number(a > b)],
  '<=': [4, (a, b) => Number(a <= b)], '>=': [4, (a, b) => Number(a >= b)],
  '+': [5, (a, b) => a + b], '-': [5, (a, b) => a - b],
  '*': [6, (a, b) => a * b], '/': [6, (a, b) => a / b],
};
const functions = {
  min: [2, Math.min], max: [2, Math.max], sqrt: [1, Math.sqrt], ln: [1, Math.log], pow: [2, Math.pow],
  abs: [1, Math.abs], round: [1, Math.round], floor: [1, Math.floor], ceil: [1, Math.ceil],
  if: [3, (condition, yes, no) => condition ? yes : no],
};
const invalid = () => { throw new Error('Check the formula, item identifiers and function arguments.'); };
const checked = value => {
  if (!Number.isFinite(value)) throw new Error('The formula has no finite result for these inputs.');
  return value;
};

// One expression per line. Intermediate results are named, evaluated once and available to subsequent lines.
function evaluate(source, variables, validate) {
  const lines = source.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  if (!lines.length || lines.length > 32 || source.length > 3000) invalid();
  for (const [index, line] of lines.entries()) {
    const tokens = line.match(/[a-zA-Z]\w*|\d+(?:\.\d+)?|<=|>=|==|!=|&&|\|\||\S/g);
    let at = 0;
    function take(value) {
      if (tokens[at] !== value) return false;
      at++;
      return true;
    }
    const name = index === lines.length - 1 ? null : tokens[at++];
    if (name && (!/^[a-zA-Z]\w*$/.test(name) || ['total', 'band'].includes(name) || variables.has(name) || !take('='))) invalid();
    function expression(precedence = 1, depth = 0, active = !validate) {
      if (depth > 40) invalid();
      const token = tokens[at++];
      let value;
      if (token === '-') value = -expression(7, depth + 1, active);
      else if (token === '(') {
        value = expression(1, depth + 1, active);
        if (!take(')')) invalid();
      } else if (Object.hasOwn(functions, token) && take('(')) {
        const [arity, fn] = functions[token], args = [];
        for (let i = 0; i < arity; i++) {
          if (i && !take(',')) invalid();
          const selected = token !== 'if' || i === 0 || (i === 1) === Boolean(args[0]);
          args.push(expression(1, depth + 1, active && selected));
        }
        if (!take(')')) invalid();
        value = active ? fn(...args) : 0;
      } else if (variables.has(token)) value = variables.get(token);
      else if (Number.isFinite(Number(token))) value = Number(token);
      else invalid();
      if (active) checked(value);
      while (Object.hasOwn(operations, tokens[at])) {
        const [rank, apply] = operations[tokens[at]];
        if (rank < precedence) break;
        at++;
        const right = expression(rank + 1, depth + 1, active);
        if (active) value = checked(apply(value, right));
      }
      return value;
    }
    const value = expression();
    if (at !== tokens.length) invalid();
    if (!name) return value;
    variables.set(name, value);
  }
}

// Choice identifiers mean option points. index_id gives the zero-based answer, even for equal-point options.
export function scoreFormula(definition, values, sum, validate = false) {
  const vars = new Map([['points', sum]]);
  for (const item of definition.items) {
    const value = values[item.id];
    if (item.options) {
      vars.set('index_' + item.id, value);
      vars.set(item.id, item.options[value]?.[0]);
    } else vars.set(item.id, item.points !== undefined ? Number(Boolean(value)) : value);
  }
  const total = definition.formula ? evaluate(definition.formula, vars, validate) : Math.round(sum * 10) / 10;
  vars.set('total', total);
  const bandValue = definition.bandFormula ? evaluate(definition.bandFormula, vars, validate) : total;
  const band = definition.bands?.filter(([minimum]) => bandValue >= minimum).at(-1);
  const display = definition.format ? definition.format.replace(/\{(\w+)\}/g, (_, key) => {
    if (key === 'band') return band?.[1] || '';
    if (!vars.has(key)) invalid();
    return String(vars.get(key) ?? '');
  }) : (definition.signed && total > 0 ? '+' : '') + total + (definition.unit ? ' ' + definition.unit : '');
  return { total, display, band: band?.[1] ?? null, tone: band?.[2] ?? null };
}
