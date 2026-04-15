import { Project, SourceFile, SyntaxKind, Node } from "ts-morph";
import path from "path";
import type { ScannedFile } from "../scanner/index.js";

export interface AnalyzedExport {
  name: string;
  kind: "function" | "class" | "type" | "interface" | "variable" | "enum";
  signature?: string;
}

export interface AnalyzedImport {
  from: string;
  fromModule: string | null; // null = external package
}

export interface AnalyzedFile {
  path: string;
  module: string;
  exports: AnalyzedExport[];
  imports: AnalyzedImport[];
}

export interface AnalyzedModule {
  name: string;
  files: AnalyzedFile[];
  exports: AnalyzedExport[];
  internalDeps: string[];   // other project modules this depends on
  externalDeps: string[];   // npm packages used
}

export function analyzeProject(root: string, files: ScannedFile[]): Map<string, AnalyzedModule> {
  const project = new Project({
    skipAddingFilesFromTsConfig: true,
    compilerOptions: { allowJs: true },
  });

  // Add all files to the project
  const absolutePaths = files.map((f) => path.join(root, f.path));
  project.addSourceFilesAtPaths(absolutePaths);

  // Analyze each file
  const analyzedFiles: AnalyzedFile[] = [];

  for (const scanned of files) {
    const absPath = path.join(root, scanned.path);
    const sourceFile = project.getSourceFile(absPath);
    if (!sourceFile) continue;

    const exports = extractExports(sourceFile);
    const imports = extractImports(sourceFile, scanned.module, files);

    analyzedFiles.push({
      path: scanned.path,
      module: scanned.module,
      exports,
      imports,
    });
  }

  // Group into modules
  const modules = new Map<string, AnalyzedModule>();

  for (const file of analyzedFiles) {
    let mod = modules.get(file.module);
    if (!mod) {
      mod = {
        name: file.module,
        files: [],
        exports: [],
        internalDeps: [],
        externalDeps: [],
      };
      modules.set(file.module, mod);
    }

    mod.files.push(file);
    mod.exports.push(...file.exports);

    for (const imp of file.imports) {
      if (imp.fromModule !== null) {
        if (!mod.internalDeps.includes(imp.fromModule) && imp.fromModule !== file.module) {
          mod.internalDeps.push(imp.fromModule);
        }
      } else {
        const pkg = imp.from;
        if (!mod.externalDeps.includes(pkg)) {
          mod.externalDeps.push(pkg);
        }
      }
    }
  }

  return modules;
}

function extractExports(sourceFile: SourceFile): AnalyzedExport[] {
  const exports: AnalyzedExport[] = [];

  // Exported functions
  for (const fn of sourceFile.getFunctions()) {
    if (!fn.isExported()) continue;
    const name = fn.getName() ?? "anonymous";
    const params = fn.getParameters()
      .map((p) => `${p.getName()}: ${simplifyType(p.getType().getText())}`)
      .join(", ");
    const returnType = simplifyType(fn.getReturnType().getText());

    exports.push({
      name,
      kind: "function",
      signature: `${name}(${params}): ${returnType}`,
    });
  }

  // Exported classes
  for (const cls of sourceFile.getClasses()) {
    if (!cls.isExported()) continue;
    const name = cls.getName() ?? "anonymous";
    const methods = cls.getMethods()
      .filter((m) => !m.getName().startsWith("#"))
      .slice(0, 8) // limit to first 8 methods
      .map((m) => {
        const params = m.getParameters()
          .map((p) => `${p.getName()}: ${simplifyType(p.getType().getText())}`)
          .join(", ");
        return `${m.getName()}(${params})`;
      });

    exports.push({
      name,
      kind: "class",
      signature: methods.length > 0
        ? `class ${name} { ${methods.join("; ")} }`
        : `class ${name}`,
    });
  }

  // Exported interfaces
  for (const iface of sourceFile.getInterfaces()) {
    if (!iface.isExported()) continue;
    const name = iface.getName();
    const props = iface.getProperties()
      .slice(0, 6)
      .map((p) => `${p.getName()}: ${simplifyType(p.getType().getText())}`);

    exports.push({
      name,
      kind: "interface",
      signature: props.length > 0
        ? `interface ${name} { ${props.join("; ")} }`
        : `interface ${name}`,
    });
  }

  // Exported types
  for (const typeAlias of sourceFile.getTypeAliases()) {
    if (!typeAlias.isExported()) continue;
    exports.push({
      name: typeAlias.getName(),
      kind: "type",
      signature: `type ${typeAlias.getName()} = ${simplifyType(typeAlias.getType().getText())}`,
    });
  }

  // Exported enums
  for (const enumDecl of sourceFile.getEnums()) {
    if (!enumDecl.isExported()) continue;
    const members = enumDecl.getMembers().map((m) => m.getName()).join(", ");
    exports.push({
      name: enumDecl.getName(),
      kind: "enum",
      signature: `enum ${enumDecl.getName()} { ${members} }`,
    });
  }

  // Exported variables (const/let)
  for (const stmt of sourceFile.getVariableStatements()) {
    if (!stmt.isExported()) continue;
    for (const decl of stmt.getDeclarations()) {
      exports.push({
        name: decl.getName(),
        kind: "variable",
        signature: `${decl.getName()}: ${simplifyType(decl.getType().getText())}`,
      });
    }
  }

  return exports;
}

function extractImports(
  sourceFile: SourceFile,
  currentModule: string,
  allFiles: ScannedFile[]
): AnalyzedImport[] {
  const imports: AnalyzedImport[] = [];

  for (const imp of sourceFile.getImportDeclarations()) {
    const specifier = imp.getModuleSpecifierValue();

    // Relative import -> find which module it belongs to
    if (specifier.startsWith(".")) {
      const dir = path.dirname(sourceFile.getFilePath());
      const resolved = path.resolve(dir, specifier);

      // Find matching file in our scanned files
      const match = allFiles.find((f) => {
        const abs = path.resolve(path.dirname(sourceFile.getFilePath()), "..", "..", "..", f.path);
        return resolved.includes(f.path.replace(/\.[^.]+$/, ""));
      });

      imports.push({
        from: specifier,
        fromModule: match?.module ?? currentModule,
      });
    } else {
      // External package
      const pkg = specifier.startsWith("@")
        ? specifier.split("/").slice(0, 2).join("/")
        : specifier.split("/")[0]!;

      imports.push({
        from: pkg,
        fromModule: null,
      });
    }
  }

  return imports;
}

function simplifyType(type: string): string {
  // Clean up import("...").Foo noise first
  let clean = type.replace(/import\("[^"]+"\)\./g, "");

  // Truncate very long types after cleanup
  if (clean.length > 100) {
    return clean.slice(0, 97) + "...";
  }
  return clean;
}
