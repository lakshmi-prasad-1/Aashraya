import { parseCsvWithLines } from "../../lib/csv";

export const MAX_IMPORT_ROWS = 500;
export const MAX_IMPORT_BYTES = 1_000_000;

export const TEMPLATE_CSV =
  "Name,Phone,Alt phone,Guardian name,Guardian phone,Address,Join date,Type,Room,Bed,Notes\r\n" +
  "Ravi Kumar,9876543210,,Suresh Kumar,9876500000,\"12 MG Road, Bengaluru\",01/06/2027,Stay + Food,101,A,\r\n" +
  "Anil Das,9123456780,,,,,2027-06-03,Food only,,,Lunch and dinner only\r\n";

export type ImportBed = { id: string; room: string; bed: string; status: string; occupied: boolean };
export type ImportType = { id: string; name: string; includes_stay: boolean };

export type ImportContext = {
  today: string;
  types: ImportType[];
  defaultTypeId: string;
  beds: ImportBed[];
  /** Phones (digits only, last 10) of residents already in the building, to warn about repeats. */
  existingPhones: Set<string>;
};

export type ImportRow = {
  full_name: string;
  phone: string;
  alt_phone: string;
  guardian_name: string;
  guardian_phone: string;
  address: string;
  notes: string;
  join_date: string;
  resident_type_id: string;
  bed_id: string;
};

export type ParsedRow = { row: number; data: ImportRow | null; label: string; bed: string; typeName: string; errors: string[]; warnings: string[] };
export type ImportAnalysis = { fatal: string | null; ignoredColumns: string[]; rows: ParsedRow[]; validCount: number; errorCount: number };

const ALIASES: Record<string, keyof ColumnMap> = {
  name: "name", "full name": "name", "resident name": "name", "resident": "name",
  phone: "phone", mobile: "phone", "phone number": "phone", "mobile number": "phone", contact: "phone",
  "alt phone": "altPhone", "alternate phone": "altPhone", "alt mobile": "altPhone", "alternate number": "altPhone",
  guardian: "guardianName", "guardian name": "guardianName", "parent name": "guardianName", "parent": "guardianName",
  "guardian phone": "guardianPhone", "parent phone": "guardianPhone", "guardian mobile": "guardianPhone", "parent mobile": "guardianPhone",
  address: "address",
  "join date": "joinDate", joined: "joinDate", "joining date": "joinDate", "date of joining": "joinDate", "check in": "joinDate", "check-in": "joinDate",
  type: "type", "resident type": "type",
  room: "room", "room no": "room", "room number": "room",
  bed: "bed", "bed no": "bed", "bed number": "bed",
  notes: "notes", note: "notes", remarks: "notes",
};
type ColumnMap = { name: number; phone: number; altPhone: number; guardianName: number; guardianPhone: number; address: number; joinDate: number; type: number; room: number; bed: number; notes: number };

const PHONE = /^[0-9+\-\s()]{6,20}$/;

export function digitsOf(phone: string): string {
  return phone.replace(/\D/g, "").slice(-10);
}

/** Accepts 2027-06-01, 01/06/2027, 01-06-2027 and 01.06.2027 (day first, as written in India). Returns null if not a real date. */
export function parseImportDate(raw: string): string | null {
  const t = raw.trim();
  let y: number, m: number, d: number;
  let match = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(t);
  if (match) { y = +match[1]; m = +match[2]; d = +match[3]; }
  else if ((match = /^(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{4})$/.exec(t))) { d = +match[1]; m = +match[2]; y = +match[3]; }
  else return null;
  const date = new Date(Date.UTC(y, m - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return null;
  if (y < 2000 || y > 2100) return null;
  return date.toISOString().slice(0, 10);
}

const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");

export function analyzeImport(csv: string, ctx: ImportContext): ImportAnalysis {
  const empty = (fatal: string): ImportAnalysis => ({ fatal, ignoredColumns: [], rows: [], validCount: 0, errorCount: 0 });
  if (csv.length > MAX_IMPORT_BYTES) return empty("The file is too large (limit 1 MB).");
  const { rows: table, lineNumbers } = parseCsvWithLines(csv);
  if (table.length === 0) return empty("The file is empty.");

  const header = table[0];
  const col: Partial<ColumnMap> = {};
  const ignored: string[] = [];
  header.forEach((h, i) => {
    const key = ALIASES[norm(h)];
    if (key && col[key] === undefined) col[key] = i;
    else if (h.trim()) ignored.push(h.trim());
  });
  if (col.name === undefined) return empty('The first row must be a header row with a "Name" column. Download the template to see the layout.');
  if ((col.room === undefined) !== (col.bed === undefined)) return empty('Use both "Room" and "Bed" columns together, or neither.');

  const body = table.slice(1);
  if (body.length === 0) return empty("The file has a header but no residents.");
  if (body.length > MAX_IMPORT_ROWS) return empty(`The file has ${body.length} residents. Import at most ${MAX_IMPORT_ROWS} at a time; split the file.`);

  const cell = (r: string[], k: keyof ColumnMap) => (col[k] === undefined ? "" : (r[col[k]!] ?? "").trim());
  const typeByName = new Map(ctx.types.map((t) => [norm(t.name), t]));
  const typeById = new Map(ctx.types.map((t) => [t.id, t]));
  const bedByKey = new Map(ctx.beds.map((b) => [`${norm(b.room)}|${norm(b.bed)}`, b]));

  const usedBeds = new Map<string, number>();
  const phoneRow = new Map<string, number>();
  const nameDigits = new Map<string, number>();
  const rows: ParsedRow[] = [];

  body.forEach((r, idx) => {
    const row = lineNumbers[idx + 1]; // the line in the spreadsheet, so messages match what the person sees
    const errors: string[] = [];
    const warnings: string[] = [];
    const name = cell(r, "name");
    const phone = cell(r, "phone");
    const alt = cell(r, "altPhone");
    const gName = cell(r, "guardianName");
    const gPhone = cell(r, "guardianPhone");
    const address = cell(r, "address");
    const notes = cell(r, "notes");
    const dateRaw = cell(r, "joinDate");
    const typeRaw = cell(r, "type");
    const room = cell(r, "room");
    const bedLabel = cell(r, "bed");

    if (!name) errors.push("Name is missing");
    if (name.length > 100) errors.push("Name is longer than 100 characters");
    if (address.length > 300) errors.push("Address is longer than 300 characters");
    if (notes.length > 500) errors.push("Notes are longer than 500 characters");
    if (gName.length > 100) errors.push("Guardian name is longer than 100 characters");

    for (const [label, value] of [["Phone", phone], ["Alt phone", alt], ["Guardian phone", gPhone]] as const) {
      if (!value) continue;
      if (/^\d(\.\d+)?e\+?\d+$/i.test(value)) errors.push(`${label} "${value}" looks like Excel turned it into scientific notation. Format the column as Text and re-save`);
      else if (!PHONE.test(value)) errors.push(`${label} "${value}" can only have digits, +, - and spaces`);
    }

    let joinDate = ctx.today;
    if (dateRaw) {
      const d = parseImportDate(dateRaw);
      if (!d) errors.push(`Join date "${dateRaw}" is not a valid date (use DD/MM/YYYY or YYYY-MM-DD)`);
      else joinDate = d;
    }

    let type = typeById.get(ctx.defaultTypeId);
    if (typeRaw) {
      type = typeByName.get(norm(typeRaw));
      if (!type) errors.push(`Type "${typeRaw}" is not one of: ${ctx.types.map((t) => t.name).join(", ")}`);
    }

    let bedId = "";
    let bedText = "";
    if (room || bedLabel) {
      bedText = `${room} · ${bedLabel}`;
      if (!room || !bedLabel) errors.push("Give both the room and the bed, or leave both empty");
      else {
        const bed = bedByKey.get(`${norm(room)}|${norm(bedLabel)}`);
        if (!bed) errors.push(`There is no bed "${bedLabel}" in room "${room}" in this building`);
        else if (bed.status !== "active") errors.push(`Bed ${room}/${bedLabel} is not available (${bed.status})`);
        else if (bed.occupied) errors.push(`Bed ${room}/${bedLabel} is already occupied`);
        else if (usedBeds.has(bed.id)) errors.push(`Bed ${room}/${bedLabel} is also given to row ${usedBeds.get(bed.id)}`);
        else if (type && !type.includes_stay) errors.push(`Type "${type.name}" does not include a stay, so it cannot have a bed`);
        else { bedId = bed.id; usedBeds.set(bed.id, row); }
      }
    }

    const d10 = digitsOf(phone);
    if (d10.length >= 6) {
      if (ctx.existingPhones.has(d10)) warnings.push("This phone number already belongs to a resident in this building");
      const earlier = phoneRow.get(d10);
      if (earlier !== undefined) {
        const sameName = nameDigits.get(`${norm(name)}|${d10}`);
        if (sameName !== undefined) errors.push(`Same name and phone as row ${sameName} (duplicate)`);
        else warnings.push(`Same phone number as row ${earlier}`);
      } else phoneRow.set(d10, row);
      if (name) nameDigits.set(`${norm(name)}|${d10}`, nameDigits.get(`${norm(name)}|${d10}`) ?? row);
    }

    const ok = errors.length === 0 && type;
    rows.push({
      row, label: name || `(row ${row})`, bed: bedText, typeName: type?.name ?? typeRaw, errors, warnings,
      data: ok ? {
        full_name: name, phone, alt_phone: alt, guardian_name: gName, guardian_phone: gPhone, address, notes,
        join_date: joinDate, resident_type_id: type!.id, bed_id: bedId,
      } : null,
    });
  });

  const errorCount = rows.filter((r) => r.errors.length > 0).length;
  return { fatal: null, ignoredColumns: ignored, rows, validCount: rows.length - errorCount, errorCount };
}
