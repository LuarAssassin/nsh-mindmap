import { extname, posix } from "node:path";
import ts from "typescript";
import { readSource } from "./files.ts";
import { report } from "./report.ts";

const scriptPattern = /\.(?:[cm]?js|jsx|[cm]?ts|tsx)$/;
const limitedPattern = /\.(?:ts|tsx|js|mjs|cjs|css|rs)$/;
const maxLines = 400;

const allowedControllerNshImports = new Set([
  "Accessor",
  "AnimatedNode",
  "AnimatedValue",
  "Signal",
  "SignalOptions",
  "batch",
  "cleanup",
  "computed",
  "createAnimatedValue",
  "effect",
  "signal",
  "untracked",
]);

export interface SourceViolation {
  offset: number;
  message: string;
}

function checkLineCount(source: string, violations: SourceViolation[]): void {
  const lines =
    source.split("\n").length - Number(source === "" || source.endsWith("\n"));
  if (lines <= maxLines) return;
  const offset = source.split("\n", maxLines).join("\n").length + 1;
  violations.push({
    offset,
    message: `File has ${lines} lines (limit: ${maxLines}). Split it by responsibility.`,
  });
}

function validateControllerNshSyntax(
  offset: number,
  node: ts.Node,
  violations: SourceViolation[],
): void {
  if (ts.isImportDeclaration(node)) {
    const clause = node.importClause;
    if (
      !clause ||
      clause.name !== undefined ||
      !clause.namedBindings ||
      !ts.isNamedImports(clause.namedBindings)
    ) {
      violations.push({
        offset,
        message:
          'src/controller/ may only use named imports from "nsh" (no namespace, default, or side-effect imports).',
      });
      return;
    }
    for (const element of clause.namedBindings.elements) {
      const importedName = (element.propertyName ?? element.name).text;
      if (!allowedControllerNshImports.has(importedName)) {
        violations.push({
          offset,
          message: `src/controller/ must remain headless (remove view import "${importedName}" from "nsh").`,
        });
      }
    }
    return;
  }

  if (ts.isExportDeclaration(node)) {
    const clause = node.exportClause;
    if (!clause || !ts.isNamedExports(clause)) {
      violations.push({
        offset,
        message: 'src/controller/ may not use wildcard re-exports from "nsh".',
      });
      return;
    }
    for (const element of clause.elements) {
      const exportedName = (element.propertyName ?? element.name).text;
      if (!allowedControllerNshImports.has(exportedName)) {
        violations.push({
          offset,
          message: `src/controller/ must remain headless (remove view export "${exportedName}" from "nsh").`,
        });
      }
    }
    return;
  }

  violations.push({
    offset,
    message:
      'src/controller/ may only reference "nsh" via static named import/export declarations.',
  });
}

function checkLayerImport(
  file: string,
  offset: number,
  specifier: string,
  node: ts.Node,
  violations: SourceViolation[],
): void {
  const isCore = file.startsWith("src/core/");
  const isController = file.startsWith("src/controller/");
  if (!isCore && !isController) return;

  if (specifier.startsWith(".")) {
    const resolved = posix.normalize(
      posix.join(posix.dirname(file), specifier),
    );
    if (isCore) {
      if (resolved !== "src/core" && !resolved.startsWith("src/core/")) {
        violations.push({
          offset,
          message: `src/core/ cannot import from outside core ("${specifier}").`,
        });
      }
      return;
    }
    const allowedInController =
      resolved === "src/core" ||
      resolved.startsWith("src/core/") ||
      resolved === "src/controller" ||
      resolved.startsWith("src/controller/");
    if (!allowedInController) {
      violations.push({
        offset,
        message: `src/controller/ can only depend on ../core or ./controller ("${specifier}" resolves to "${resolved}").`,
      });
    }
    return;
  }

  if (isCore) {
    violations.push({
      offset,
      message: `src/core/ must remain zero-dependency; remove import "${specifier}".`,
    });
    return;
  }

  if (specifier !== "nsh") {
    violations.push({
      offset,
      message: `src/controller/ may only import headless reactive primitives from "nsh", not "${specifier}".`,
    });
    return;
  }

  validateControllerNshSyntax(offset, node, violations);
}

function checkTs(
  file: string,
  source: string,
  ast: ts.SourceFile,
  violations: SourceViolation[],
): void {
  const scanner = ts.createScanner(
    ts.ScriptTarget.Latest,
    false,
    ast.languageVariant,
    source,
  );

  function scanTrivia(start: number, end: number): void {
    scanner.setTextPos(start);
    for (
      let token = scanner.scan();
      scanner.getTokenPos() < end;
      token = scanner.scan()
    ) {
      if (
        token === ts.SyntaxKind.SingleLineCommentTrivia ||
        token === ts.SyntaxKind.MultiLineCommentTrivia
      ) {
        violations.push({
          offset: scanner.getTokenPos(),
          message: "Remove the source comment and put explanations in docs/.",
        });
      }
    }
  }

  function scanTokens(node: ts.Node): void {
    const children = node.getChildren(ast);
    if (children.length > 0) {
      for (const child of children) scanTokens(child);
    } else {
      const start = node.getStart(ast);
      if (node.pos < start) scanTrivia(node.pos, start);
    }
  }

  const isHeadlessLayer =
    file.startsWith("src/core/") || file.startsWith("src/controller/");

  function visitNode(node: ts.Node): void {
    const offset = node.getStart(ast);
    if (node.kind === ts.SyntaxKind.AnyKeyword) {
      violations.push({
        offset,
        message: "Use a concrete type or validate unknown at the boundary.",
      });
    }
    if (ts.isAsExpression(node) || ts.isTypeAssertionExpression(node)) {
      let expression: ts.Expression = node.expression;
      while (ts.isParenthesizedExpression(expression)) {
        expression = expression.expression;
      }
      if (
        ts.isAsExpression(expression) ||
        ts.isTypeAssertionExpression(expression)
      ) {
        let type: ts.TypeNode = expression.type;
        while (ts.isParenthesizedTypeNode(type)) type = type.type;
        if (type.kind === ts.SyntaxKind.UnknownKeyword) {
          violations.push({
            offset,
            message:
              "Remove the double assertion through unknown and validate the value.",
          });
        }
      }
    }
    if (
      ts.isIdentifier(node) &&
      ["xit", "xtest", "xdescribe"].includes(node.text)
    ) {
      violations.push({
        offset,
        message: "Run the test instead of skipping it.",
      });
    }
    if (
      (ts.isPropertyAccessExpression(node) &&
        /^(?:skip|skipIf)$/.test(node.name.text)) ||
      (ts.isElementAccessExpression(node) &&
        ts.isStringLiteralLike(node.argumentExpression) &&
        /^(?:skip|skipIf)$/.test(node.argumentExpression.text))
    ) {
      violations.push({
        offset,
        message: "Remove the skip modifier so the test runs.",
      });
    }

    if (
      isHeadlessLayer &&
      (ts.isJsxElement(node) ||
        ts.isJsxSelfClosingElement(node) ||
        ts.isJsxFragment(node))
    ) {
      violations.push({
        offset,
        message: "Keep src/core/ and src/controller/ headless without JSX.",
      });
    }

    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
      const specifier = node.moduleSpecifier;
      if (specifier && ts.isStringLiteralLike(specifier)) {
        checkLayerImport(
          file,
          specifier.getStart(ast),
          specifier.text,
          node,
          violations,
        );
      }
    } else if (
      ts.isCallExpression(node) &&
      node.expression.kind === ts.SyntaxKind.ImportKeyword
    ) {
      const firstArg = node.arguments[0];
      if (firstArg && ts.isStringLiteralLike(firstArg)) {
        checkLayerImport(
          file,
          firstArg.getStart(ast),
          firstArg.text,
          node,
          violations,
        );
      } else if (isHeadlessLayer) {
        violations.push({
          offset,
          message:
            "Computed dynamic import() is forbidden inside headless core/controller layers.",
        });
      }
    } else if (ts.isImportTypeNode(node)) {
      if (
        ts.isLiteralTypeNode(node.argument) &&
        ts.isStringLiteralLike(node.argument.literal)
      ) {
        checkLayerImport(
          file,
          node.argument.literal.getStart(ast),
          node.argument.literal.text,
          node,
          violations,
        );
      }
    } else if (
      ts.isImportEqualsDeclaration(node) &&
      ts.isExternalModuleReference(node.moduleReference)
    ) {
      const expr = node.moduleReference.expression;
      if (ts.isStringLiteralLike(expr)) {
        checkLayerImport(file, expr.getStart(ast), expr.text, node, violations);
      }
    }

    ts.forEachChild(node, visitNode);
  }

  scanTokens(ast);
  visitNode(ast);
}

function checkCss(source: string, violations: SourceViolation[]): void {
  const index = source.indexOf("/*");
  if (index !== -1) {
    violations.push({
      offset: index,
      message: "Remove the CSS comment and put explanations in docs/.",
    });
  }
}

export function inspectSource(file: string, source: string): SourceViolation[] {
  const violations: SourceViolation[] = [];
  if (!limitedPattern.test(file) && !scriptPattern.test(file)) {
    return violations;
  }
  if (
    (file.startsWith("src/core/") || file.startsWith("src/controller/")) &&
    /\.[jt]sx$/i.test(file)
  ) {
    violations.push({
      offset: 0,
      message:
        "Use .ts instead of .tsx/.jsx inside headless core/controller layers.",
    });
  }
  if (limitedPattern.test(file)) checkLineCount(source, violations);
  if (scriptPattern.test(file)) {
    const ast = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
    checkTs(file, source, ast, violations);
  }
  if (extname(file) === ".css") checkCss(source, violations);
  return violations;
}

export function checkSource(file: string): void {
  if (!limitedPattern.test(file) && !scriptPattern.test(file)) return;
  const source = readSource(file);
  for (const violation of inspectSource(file, source)) {
    report(file, source, violation.offset, violation.message);
  }
}
