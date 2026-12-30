# Backend File and Folder Organisation

Canonical rules for splitting oversized backend files and grouping `z_Api` transport files by domain.

Read this when a backend source file exceeds the 500-line decomposition trigger, or when two or more `z_Api` files share a common domain prefix. The 500-line limit is the enforced `max-lines` lint rule in `eslint.config.js`.

Use alongside:

- `src/backend/AGENTS.md` — backend non-negotiables and the required-documentation read gate
- `docs/developer/backend/api-layer.md` — API layer design and the sole-transport registry
- `docs/developer/frontend/frontend-architecture.md` — the equivalent frontend file/folder conventions

## Large file decomposition (facade pattern)

When a non-API backend file (`y_controllers/`, `Models/`, `DocumentParsers/`, `Assessors/`,
`RequestHandlers/`, `GoogleDriveManager/`, etc.) exceeds **500 lines**, decomposition is
mandatory. Do not leave a file above this threshold merely because the current change did not
create the excess, or because the file is inconvenient to split. Decompose it using the
**facade-pattern** established by `AssignmentDefinitionController`:

1. **Create a folder** named after the original file/class (e.g. `ABClassController/`).
2. **Create `index.js`** as the facade — it exports the original public class, which delegates
   to sub-classes injected in the constructor.
3. **Create sub-classes** at natural responsibility boundaries. Each sub-class file should own
   one coherent concern (e.g. persistence, validation, response mapping, reference data).
   Name them after their concern (e.g. `ABClassPersistence.js`, `ABClassValidation.js`).

The pattern is in use in `src/backend/y_controllers/AssignmentDefinition/`: a facade `index.js`
exports `AssignmentDefinitionController`, and sub-class files such as
`AssignmentDefinitionPersistence.js` and `AssignmentDefinitionValidation.js` are named after their
concern.

Rules:

- Do not split files under 500 lines unless there is a clear maintainability reason.
- Treat 500 lines as a hard decomposition trigger for files in scope. If work touches a file
  already above the threshold, decompose that file in the same change.
- Never game the threshold by reformatting code, removing blank lines, joining statements,
  shortening names, or condensing, deleting, or otherwise weakening documentation and JSDoc.
  A lower line count is not decomposition; the file must be split into coherent responsibility
  modules according to the rules above.
- Keep the public API surface (method names and signatures) identical after decomposition;
  the facade must preserve backward compatibility.
- Do not pre-emptively split files that are approaching 500 lines; wait until the threshold
  is crossed or a concrete maintenance need arises.
- When splitting, keep GAS concatenation order in mind — the facade file (`index.js`) must
  load after all sub-class files. Use numeric prefixes on sub-class files if dependency
  ordering requires it.
- Sub-class constructors should accept their dependencies via a single options object
  parameter for consistency with the existing pattern.

## API domain folder organisation (`z_Api`)

When two or more `z_Api` files share a common domain prefix, group them into a domain folder
named after that prefix.

The domain prefix is the leading lowercase segment of the filename, up to but not including the
first capital letter (for example, `abclass` in `abclassMutations.js`, `abclassRead.js`, and
`abclassValidation.js`).

For example, the `abclass` domain files for mutations, reads and validation live in
`src/backend/z_Api/abclass/`.

Domain grouping need not swallow every file sharing a prefix: the assignment-definition
validators live in `assignmentDefinition/`, while `assignmentDefinitionTransport.js`
deliberately remains flat as a single-file-domain exception.

Rules:

- Create a domain folder when **at least 2 files** share a common domain prefix.
- Keep trailing-underscore private function and `module.exports` patterns intact inside
  the moved files (see `src/backend/AGENTS.md` §4, "API entry layer").
- Keep single-file domains flat in `z_Api/`. Do not create folders for them.
- Update `ALLOWLISTED_METHOD_HANDLERS` import paths in `z_apiHandler.js` if relative paths
  change due to folder nesting.
- Ensure `module.exports` exports are updated to reflect the new path for test imports.
