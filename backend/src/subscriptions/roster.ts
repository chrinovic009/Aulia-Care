/**
 * The monthly list of a company's employees who are covered: read from the
 * PDF the company sends (rows of cells), then compared with the employees
 * already registered (entries, exits, unchanged). Pure logic: no database.
 */
export type RosterEmployee = {
  lastName: string;
  firstName: string;
  middleName?: string | null;
  policyNumber: string;
  gender?: string | null;
  dateOfBirth?: string | null;
  phone?: string | null;
  profession?: string | null;
  employeeNumber?: string | null;
};

type Column = keyof RosterEmployee;

const plain = (value: string) => value.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** Header words of each column, as companies write them. */
const HEADERS: Array<[Column, RegExp]> = [
  ['policyNumber', /^(n|no|num|numero)? ?(de )?(police|polic|carte|assure|adherent|beneficiaire|code)\b|^police|^n police/],
  ['employeeNumber', /^(n |no |numero )?(matricule|mat)\b/],
  ['middleName', /^post ?nom|^postnom/],
  ['firstName', /^prenom|^prenoms/],
  ['lastName', /^nom(s)?( de famille)?$|^nom /],
  ['gender', /^sexe|^genre|^s$/],
  ['dateOfBirth', /^(date de )?naissance|^ne le|^date naiss|^ddn/],
  ['phone', /^tel|^telephone|^phone|^contact/],
  ['profession', /^fonction|^profession|^poste|^qualite/],
];

/** Column of a header cell, or null. */
export function headerColumn(cell: string): Column | null {
  const text = plain(cell);
  if (!text) return null;
  if (/^noms? (et )?prenoms?|^nom complet|^identite|^nom post ?nom/.test(text)) return 'lastName';
  for (const [column, pattern] of HEADERS) if (pattern.test(text)) return column;
  return null;
}

const normalizeGender = (value: string) => {
  const text = plain(value);
  if (['m', 'h', 'masculin', 'homme', 'male'].includes(text)) return 'M';
  if (['f', 'feminin', 'femme', 'female'].includes(text)) return 'F';
  return null;
};

/** dd/mm/yyyy, dd-mm-yyyy or yyyy-mm-dd → yyyy-mm-dd. */
const normalizeDate = (value: string) => {
  const text = value.trim();
  let match = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(text);
  if (match) return `${match[3]}-${match[2].padStart(2, '0')}-${match[1].padStart(2, '0')}`;
  match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  return match ? text : null;
};

export const normalizePolicy = (value: string) => value.toUpperCase().replace(/\s+/g, '').trim();

/**
 * Employees from the table rows of the document: the header row names the
 * columns, the following rows are employees. When the name is in one column
 * ("NOM Postnom Prénom"), it is split. Rows without a policy number are set
 * aside with a warning, for the reception to complete.
 */
export function parseRoster(rows: string[][]): { employees: RosterEmployee[]; warnings: string[] } {
  const warnings: string[] = [];
  let headerIndex = -1;
  let columns: Array<Column | null> = [];
  for (let index = 0; index < rows.length; index++) {
    const mapped = rows[index].map(headerColumn);
    const found = new Set(mapped.filter(Boolean));
    if ((found.has('lastName') || found.has('firstName')) && (found.has('policyNumber') || found.has('employeeNumber'))) {
      headerIndex = index;
      columns = mapped;
      break;
    }
  }
  if (headerIndex < 0) {
    return { employees: [], warnings: ['Le tableau des employés n’a pas été reconnu (il faut au moins les colonnes « Nom » et « N° police » ou « Matricule »). Saisissez ou corrigez la liste à la main.'] };
  }
  const singleName = columns.filter((column) => column === 'lastName').length === 1 && !columns.includes('firstName');
  const employees: RosterEmployee[] = [];
  for (const row of rows.slice(headerIndex + 1)) {
    if (row.every((cell) => !cell.trim())) continue;
    // A repeated header (new page) or a total line is not an employee.
    if (row.some((cell) => headerColumn(cell) === 'policyNumber') || /^total/i.test(plain(row.join(' ')))) continue;
    const value: Partial<Record<Column, string>> = {};
    row.forEach((cell, index) => {
      const column = columns[index];
      if (column && cell.trim()) value[column] = value[column] ? `${value[column]} ${cell.trim()}` : cell.trim();
    });
    let { lastName = '', firstName = '', middleName = '' } = value;
    if (singleName && lastName) {
      const parts = lastName.split(/\s+/).filter(Boolean);
      lastName = parts[0] ?? '';
      firstName = parts.length > 1 ? parts[parts.length - 1] : '';
      middleName = parts.slice(1, -1).join(' ');
    }
    const policyNumber = normalizePolicy(value.policyNumber ?? value.employeeNumber ?? '');
    if (!lastName && !firstName) continue;
    if (!policyNumber) { warnings.push(`${[lastName, firstName].join(' ').trim()} : numéro de police absent.`); }
    employees.push({
      lastName, firstName, middleName: middleName || null, policyNumber,
      gender: value.gender ? normalizeGender(value.gender) : null,
      dateOfBirth: value.dateOfBirth ? normalizeDate(value.dateOfBirth) : null,
      phone: value.phone?.replace(/[^\d+]/g, '') || null,
      profession: value.profession ?? null,
      employeeNumber: value.employeeNumber ?? null,
    });
  }
  if (!employees.length) warnings.push('Aucun employé trouvé sous l’en-tête du tableau.');
  return { employees, warnings };
}

export type RegisteredEmployee = { id: string; policyNumber: string; firstName: string; lastName: string; middleName: string | null; status: 'ACTIVE' | 'SUSPENDED' | 'INACTIVE'; patientId: string | null };

export type RosterDiff = {
  /** On the list, not registered yet: created. */
  added: RosterEmployee[];
  /** On the list again after an absence: covered again. */
  returning: Array<RosterEmployee & { id: string }>;
  /** On the list and already covered. */
  unchanged: Array<RosterEmployee & { id: string }>;
  /** Covered last month, absent from the list: no longer covered, they become private patients. */
  removed: RegisteredEmployee[];
  /** Same policy number twice in the list. */
  duplicates: string[];
};

export function diffRoster(list: RosterEmployee[], registered: RegisteredEmployee[]): RosterDiff {
  const byPolicy = new Map(registered.map((employee) => [normalizePolicy(employee.policyNumber), employee]));
  const seen = new Set<string>();
  const duplicates: string[] = [];
  const diff: RosterDiff = { added: [], returning: [], unchanged: [], removed: [], duplicates };
  for (const employee of list) {
    const key = normalizePolicy(employee.policyNumber);
    if (seen.has(key)) { duplicates.push(key); continue; }
    seen.add(key);
    const known = byPolicy.get(key);
    if (!known) diff.added.push({ ...employee, policyNumber: key });
    else if (known.status === 'ACTIVE') diff.unchanged.push({ ...employee, policyNumber: key, id: known.id });
    else diff.returning.push({ ...employee, policyNumber: key, id: known.id });
  }
  diff.removed = registered.filter((employee) => employee.status === 'ACTIVE' && !seen.has(normalizePolicy(employee.policyNumber)));
  return diff;
}

/** "2026-12" */
export const rosterPeriod = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;

/** A piece of text of a PDF line and its horizontal position. */
export type PlacedCell = { x: number; text: string };

/**
 * Puts the cells of each PDF line under the columns of the table header, by
 * position: an empty cell in the PDF leaves its column empty instead of
 * shifting the next ones. Lines before the header stay as they are.
 */
export function alignRows(lines: PlacedCell[][]): string[][] {
  const headerIndex = lines.findIndex((line) => {
    const columns = new Set(line.map((cell) => headerColumn(cell.text)).filter(Boolean));
    return (columns.has('lastName') || columns.has('firstName')) && (columns.has('policyNumber') || columns.has('employeeNumber'));
  });
  if (headerIndex < 0) return lines.map((line) => line.map((cell) => cell.text));
  const starts = lines[headerIndex].map((cell) => cell.x);
  const columnOf = (x: number) => {
    let best = 0;
    for (let index = 0; index < starts.length; index++) if (starts[index] <= x + 6) best = index;
    return best;
  };
  return lines.map((line, index) => {
    if (index <= headerIndex) return line.map((cell) => cell.text);
    const row = starts.map(() => '');
    for (const cell of line) {
      const column = columnOf(cell.x);
      row[column] = row[column] ? `${row[column]} ${cell.text}` : cell.text;
    }
    return row;
  });
}
