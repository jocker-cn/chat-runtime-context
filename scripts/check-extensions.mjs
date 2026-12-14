import { readFileSync, readdirSync } from "node:fs";
import { posix as path } from "node:path";
import ts from "typescript";

const features = "src/features";
const demo = "src/chat/demo";
const commands = `${features}/plugin-command`;
const core = [
  ...["workbench", "plugin-command", "message-chart", "ai-config", "ai-response-trace", "pendo"]
    .flatMap((name) => sources(`${features}/${name}`)),
  `${features}/workspaceApi.ts`,
  ...sources("src/plugins/ag-ui-response-trace"),
];
// Keep host integration checks separate from the import restrictions on reusable modules.
const host = [
  ...sources(`${features}/stocks`), ...sources(`${demo}/extension-poc`), ...sources(`${demo}/adapters`),
  ...["demoRenderer.tsx", "MarkdownMessage.tsx", "demoMessage.ts", "ApiRequestAction.tsx",
    "MessageContentEditor.tsx", "ThinkContent.tsx", "thinkingActivity.ts", "mcpAppActivity.ts", "workflowActivity.ts"]
    .map((name) => `${demo}/${name}`),
];
const problems = [];
let maxLength = 0;

function sources(directory) {
  return readdirSync(directory, { recursive: true })
    .filter((name) => /\.tsx?$/.test(name) && !name.endsWith(".d.ts"))
    .map((name) => `${directory}/${name.replaceAll("\\", "/")}`);
}

function isControl(node) {
  return ts.isIterationStatement(node, false) || ts.isSwitchStatement(node) || ts.isTryStatement(node) ||
    (ts.isIfStatement(node) && node.parent.elseStatement !== node);
}

function checkIf(node, report) {
  if (!ts.isBlock(node.thenStatement)) { report("Wrap the if branch in braces."); }
  const other = node.elseStatement;
  if (other && !ts.isBlock(other) && !ts.isIfStatement(other)) { report("Wrap the else branch in braces."); }
}

function returnsMarkup(value) {
  if (!value) { return false; }
  if (ts.isParenthesizedExpression(value)) { return returnsMarkup(value.expression); }
  if (ts.isCallExpression(value) && ts.isIdentifier(value.expression) && value.expression.text === "createPortal") {
    return returnsMarkup(value.arguments[0]);
  }
  if (ts.isConditionalExpression(value)) {
    return returnsMarkup(value.whenTrue) || returnsMarkup(value.whenFalse);
  }
  return ts.isJsxElement(value) || ts.isJsxSelfClosingElement(value) || ts.isJsxFragment(value);
}

// Ignore the component shell only. visit() still checks every nested handler and hook callback.
function isComponent(node) {
  const name = node.name ?? node.parent?.name;
  if (!name || !ts.isIdentifier(name) || !/^[A-Z]/.test(name.text)) { return false; }
  if (!ts.isBlock(node.body)) { return returnsMarkup(node.body); }
  return node.body.statements.some((item) => ts.isReturnStatement(item) && returnsMarkup(item.expression));
}

function checkFunction(node, depth, report, checkLength) {
  if (depth > 4) { report(`Function nesting is ${depth} levels (maximum 4).`); }
  if (!checkLength || isComponent(node)) { return; }
  const source = node.getSourceFile();
  const line = (offset) => source.getLineAndCharacterOfPosition(offset).line;
  const length = line(node.end - 1) - line(node.getStart()) + 1;
  maxLength = Math.max(maxLength, length);
  if (length > 15) { report(`Function spans ${length} lines (maximum 15).`); }
}

function visit(node, checkLength, functions = 0, controls = 0, caught = false) {
  const report = (message) => problem(node, message);
  if (ts.isFunctionLike(node) && node.body) {
    checkFunction(node, ++functions, report, checkLength);
    controls = 0;
    caught = false;
  }
  if (ts.isIfStatement(node)) { checkIf(node, report); }
  if (ts.isThrowStatement(node) && caught) { report("Throw caught in the same function."); }
  if (isControl(node) && ++controls > 4) { report(`Control flow nests ${controls} levels (maximum 4).`); }
  ts.forEachChild(node, (child) => {
    const handled = ts.isTryStatement(node) && !!node.catchClause && node.tryBlock === child;
    visit(child, checkLength, functions, controls, caught || handled);
  });
}

function problem(node, message) {
  const source = node.getSourceFile();
  const { line } = source.getLineAndCharacterOfPosition(node.getStart());
  problems.push(`${source.fileName}:${line + 1} ${message}`);
}

function isComposer(file) {
  return file.startsWith(`${commands}/composer/`) ||
    ["catalog", "contract", "submission", "CommandMessageContent"].some((name) =>
      file === `${commands}/${name}` || file === `${commands}/${name}.ts` || file === `${commands}/${name}.tsx`);
}

function checkImports(source) {
  const file = source.fileName;
  const workbench = `${features}/workbench/`;
  for (const statement of source.statements) {
    const target = statement.moduleSpecifier?.text;
    if (!target?.startsWith(".")) { continue; }
    const dependency = path.join(path.dirname(file), target);
    if (dependency === "src/theme/tokens.css") { continue; }
    const invalid = dependency.startsWith("src/chat/") || dependency.startsWith(`${features}/stocks`) ||
      (file.startsWith(workbench) && !dependency.startsWith(workbench)) ||
      (isComposer(file) && !isComposer(dependency));
    if (invalid) { problem(statement, `Unexpected dependency on ${target}.`); }
  }
}

function check(file, portable) {
  const source = ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true);
  const checkLength = portable || file.endsWith(".tsx") || file.startsWith(`${demo}/extension-poc/`) ||
    file.startsWith(`${features}/stocks/`);
  visit(source, checkLength);
  if (portable) { checkImports(source); }
}

for (const file of core) { check(file, true); }
for (const file of host) { check(file, false); }
console.log(`Checked ${core.length} reusable files and ${host.length} host files. Longest checked function: ${maxLength} lines. ${problems.length} issues.`);
if (problems.length) {
  console.error(problems.join("\n"));
  process.exitCode = 1;
}
