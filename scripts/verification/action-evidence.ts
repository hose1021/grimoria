// Syntactic production UI callsite evidence, not runtime reachability or a
// proof of dynamic binding/control flow. Recognizes the UI ports and table
// action facade; excludes inert text, previews, tests and entry forwarders.
import { readFileSync, readdirSync } from "node:fs";
import { join, relative } from "node:path";
import ts from "typescript";

function propertyName(node: ts.Node): string | null {
  return ts.isIdentifier(node) || ts.isStringLiteralLike(node) ? node.text : null;
}

function accessedName(node: ts.Expression): string | null {
  if (ts.isPropertyAccessExpression(node)) return node.name.text;

  if (ts.isElementAccessExpression(node) && ts.isStringLiteralLike(node.argumentExpression))
    return node.argumentExpression.text;

  return ts.isIdentifier(node) ? node.text : null;
}

function receiver(node: ts.Expression): ts.Expression | null {
  return ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)
    ? node.expression
    : null;
}

function literalBoolean(expression: ts.Expression): boolean | undefined {
  if (ts.isParenthesizedExpression(expression)) return literalBoolean(expression.expression);

  if (expression.kind === ts.SyntaxKind.TrueKeyword) return true;

  if (expression.kind === ts.SyntaxKind.FalseKeyword) return false;

  return undefined;
}

function unreachable(node: ts.Node): boolean {
  const parent = node.parent;

  if (!parent) return false;

  if (ts.isIfStatement(parent) || ts.isConditionalExpression(parent)) {
    const value = literalBoolean(ts.isIfStatement(parent) ? parent.expression : parent.condition);

    if (ts.isIfStatement(parent))
      return (
        (value === false && parent.thenStatement === node) ||
        (value === true && parent.elseStatement === node)
      );

    return (
      (value === false && parent.whenTrue === node) || (value === true && parent.whenFalse === node)
    );
  }

  if (ts.isWhileStatement(parent) && parent.statement === node)
    return literalBoolean(parent.expression) === false;

  if (ts.isForStatement(parent) && parent.statement === node && parent.condition)
    return literalBoolean(parent.condition) === false;

  // Statements after a direct unconditional return/throw cannot execute.
  // A function declaration is hoisted and can still be called before the return.
  if (ts.isBlock(parent) && ts.isStatement(node) && !ts.isFunctionDeclaration(node)) {
    const index = parent.statements.indexOf(node);

    if (
      index > 0 &&
      parent.statements
        .slice(0, index)
        .some((statement) => ts.isReturnStatement(statement) || ts.isThrowStatement(statement))
    )
      return true;
  }

  if (ts.isBinaryExpression(parent) && parent.right === node) {
    const value = literalBoolean(parent.left);

    return (
      (parent.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken && value === false) ||
      (parent.operatorToken.kind === ts.SyntaxKind.BarBarToken && value === true)
    );
  }

  return false;
}

function isUiPortReceiver(node: ts.Expression | null): boolean {
  return (
    node !== null &&
    accessedName(node) === "commands" &&
    receiver(node) !== null &&
    accessedName(receiver(node)!) === "ports"
  );
}

function dispatchedObject(object: ts.ObjectLiteralExpression, file: string): boolean {
  let expression: ts.Expression = object;

  for (;;) {
    const parent = expression.parent;

    if (!parent) return false;

    if (
      ts.isParenthesizedExpression(parent) ||
      ts.isAsExpression(parent) ||
      ts.isSatisfiesExpression(parent) ||
      ts.isNonNullExpression(parent)
    ) {
      expression = parent;
      continue;
    }

    if (
      ts.isConditionalExpression(parent) &&
      (parent.whenTrue === expression || parent.whenFalse === expression)
    ) {
      expression = parent;
      continue;
    }

    if (!ts.isCallExpression(parent) || !parent.arguments.includes(expression)) return false;
    const name = accessedName(parent.expression);
    const target = receiver(parent.expression);

    return (
      (name === "run" && target !== null && accessedName(target) === "actions") ||
      (name === "dispatch" && isUiPortReceiver(target)) ||
      (name === "run" &&
        ts.isIdentifier(parent.expression) &&
        file.replaceAll("\\", "/").endsWith("/screens/table/index.tsx"))
    );
  }
}

export function actionReferences(source: string, file = "action.tsx"): Map<string, number> {
  const parsed = ts.createSourceFile(
    file,
    source,
    ts.ScriptTarget.Latest,
    true,
    file.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );

  const counts = new Map<string, number>();
  const add = (command: string) => counts.set(command, (counts.get(command) ?? 0) + 1);

  const visit = (node: ts.Node): void => {
    if (unreachable(node)) return;

    if (
      ts.isPropertyAssignment(node) &&
      propertyName(node.name) === "type" &&
      ts.isStringLiteralLike(node.initializer) &&
      ts.isObjectLiteralExpression(node.parent) &&
      dispatchedObject(node.parent, file)
    )
      add(node.initializer.text);

    if (ts.isCallExpression(node)) {
      const object = receiver(node.expression);
      const name = accessedName(node.expression);

      if (isUiPortReceiver(object) && name && name !== "dispatch" && name !== "preview") add(name);
    }

    ts.forEachChild(node, visit);
  };

  visit(parsed);

  return counts;
}

export function commandReferences(source: string, command: string, file?: string): number {
  return actionReferences(source, file).get(command) ?? 0;
}

export function isProductionActionSource(file: string): boolean {
  return (
    /\.(ts|tsx)$/.test(file) &&
    !/\.test(?:-d)?\.(ts|tsx)$/.test(file) &&
    !/(?:^|\/)(?:test-entry|test-probe)\.(ts|tsx)$/.test(file)
  );
}

export function productionUiActionReferences(root: string): Map<string, number> {
  const counts = new Map<string, number>();

  const visit = (dir: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);

      if (entry.isDirectory()) visit(path);
      else if (
        entry.isFile() &&
        isProductionActionSource(relative(root, path).replaceAll("\\", "/"))
      ) {
        for (const [command, count] of actionReferences(readFileSync(path, "utf8"), path))
          counts.set(command, (counts.get(command) ?? 0) + count);
      }
    }
  };

  for (const dir of ["src/ui", "src/entry"]) visit(join(root, dir));

  return counts;
}
