import {
  ExtensionContext,
  languages,
  TextDocument,
  TextEdit,
  workspace,
  window,
  Range,
  DocumentSelector,
  OutputChannel,
} from "vscode";
import * as cp from "child_process";
import * as path from "path";

let outputChannel: OutputChannel;

/**
 * Replaces ${workspaceRoot}, ${workspaceFolder}, ${cwd}, and any environment variables.
 */
function resolvePath(filePath: string, document: TextDocument): string {
  const folder = workspace.getWorkspaceFolder(document.uri);
  const rootPath = folder
    ? folder.uri.fsPath
    : workspace.workspaceFolders?.[0]?.uri.fsPath;
  return filePath
    .replace(/\${workspaceRoot}/g, rootPath || ".")
    .replace(/\${workspaceFolder}/g, rootPath || ".")
    .replace(/\${cwd}/g, process.cwd())
    .replace(/\${env\.([^}]+)}/g, (sub, envName) => {
      return process.env[envName] || "";
    });
}

/**
 * Executes the Verible formatter and returns the TextEdits.
 */
async function formatDocument(document: TextDocument): Promise<TextEdit[]> {
  const config = workspace.getConfiguration(
    "only-verible-verilog-format",
    document.uri,
  );
  const rawPath = config.get<string>(
    "executablePath",
    "verible-verilog-format",
  );
  const exePath = resolvePath(rawPath, document);

  outputChannel.appendLine(`Using executable path: ${exePath}`);

  // For relative paths, the working directory must be set appropriately.
  // Use the workspace folder's path, or the document's directory as a fallback.
  const folder = workspace.getWorkspaceFolder(document.uri);
  const cwd = folder?.uri.fsPath || path.dirname(document.uri.fsPath);

  // Define the full document range
  const lastLine = document.lineAt(document.lineCount - 1);
  const fullRange = new Range(
    0,
    0,
    document.lineCount - 1,
    lastLine.text.length,
  );

  try {
    const { stdout, stderr } = await new Promise<{
      stdout: string;
      stderr: string;
    }>((resolve, reject) => {
      const child = cp.execFile(
        exePath,
        ["-"],
        { encoding: "utf8", maxBuffer: 1024 * 1024, cwd },
        (err, stdout, stderr) => {
          if (err) reject(err);
          else resolve({ stdout, stderr });
        },
      );
      if (child.stdin) {
        child.stdin.write(document.getText());
        child.stdin.end();
      }
    }).catch((err) => {
      // Handle "File not found" specifically
      if (err.code === "ENOENT") {
        window.showErrorMessage(
          `verible-verilog-format not found. Check path: ${exePath}`,
        );
      }
      throw err;
    });

    if (stderr) {
      outputChannel.appendLine(`Stderr: ${stderr}`);
    }

    return stdout.trim().length > 0
      ? [TextEdit.replace(fullRange, stdout)]
      : [];
  } catch (error: any) {
    outputChannel.appendLine(`Formatting Error: ${error.message}`);
    return [];
  }
}

export function activate(context: ExtensionContext) {
  outputChannel = window.createOutputChannel("Only Verible Verilog Format");

  const selector: DocumentSelector = [
    { language: "verilog", scheme: "file" },
    { language: "systemverilog", scheme: "file" },
  ];

  const formatterProvider = languages.registerDocumentFormattingEditProvider(
    selector,
    {
      provideDocumentFormattingEdits: (document) => formatDocument(document),
    },
  );

  context.subscriptions.push(outputChannel, formatterProvider);
}

export function deactivate() {}
