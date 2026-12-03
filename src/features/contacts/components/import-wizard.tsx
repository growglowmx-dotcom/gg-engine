"use client";

import { FileUp } from "lucide-react";
import Link from "next/link";
import Papa from "papaparse";
import { useMemo, useState, useTransition } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  guessMapping,
  IMPORT_FIELD_LABELS,
  IMPORT_FIELDS,
  MAX_IMPORT_ROWS,
  prepareContactImport,
  type ColumnMapping,
} from "@/domain/contacts-import";
import { formatPhone } from "@/lib/phone";

import { importContacts, type ImportReport } from "../actions";

type Parsed = { fileName: string; headers: string[]; rows: Record<string, string>[] };

export function ImportWizard() {
  const [parsed, setParsed] = useState<Parsed | null>(null);
  const [mapping, setMapping] = useState<ColumnMapping>({});
  const [overwrite, setOverwrite] = useState(false);
  const [report, setReport] = useState<ImportReport | null>(null);
  const [pending, startTransition] = useTransition();

  const preview = useMemo(
    () => (parsed && mapping.phone ? prepareContactImport(parsed.rows, mapping) : null),
    [parsed, mapping],
  );

  const onFile = (file: File | undefined) => {
    if (!file) return;
    setReport(null);
    Papa.parse<Record<string, string>>(file, {
      header: true,
      skipEmptyLines: "greedy",
      transformHeader: (h) => h.trim(),
      complete: (result) => {
        const headers = (result.meta.fields ?? []).filter(Boolean);
        if (!headers.length) {
          toast.error("No se encontraron columnas. ¿El archivo tiene encabezados?");
          return;
        }
        if (result.data.length > MAX_IMPORT_ROWS) {
          toast.error(
            `El archivo tiene ${result.data.length} filas; el máximo es ${MAX_IMPORT_ROWS}.`,
          );
          return;
        }
        setParsed({ fileName: file.name, headers, rows: result.data });
        setMapping(guessMapping(headers));
      },
      error: (err) => toast.error(`No se pudo leer el CSV: ${err.message}`),
    });
  };

  const submit = () => {
    if (!parsed || !mapping.phone) return;
    // Solo mandamos las columnas mapeadas (menos datos por la red).
    const cols = Object.values(mapping).filter(Boolean) as string[];
    const rows = parsed.rows.map((r) => Object.fromEntries(cols.map((c) => [c, r[c] ?? ""])));
    startTransition(async () => {
      const res = await importContacts({
        rows,
        mapping: { ...mapping, phone: mapping.phone! },
        overwrite,
      });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      setReport(res.data);
      toast.success("Importación terminada");
    });
  };

  if (report) {
    return (
      <div className="space-y-4" data-testid="import-report">
        <div className="grid gap-3 sm:grid-cols-4">
          {[
            ["Creados", report.created],
            ["Actualizados", report.updated],
            ["Inválidos", report.invalid.length],
            ["Repetidos en el archivo", report.duplicatesInFile],
          ].map(([label, value]) => (
            <div key={label} className="rounded-lg border p-4">
              <p className="text-sm text-muted-foreground">{label}</p>
              <p
                className="text-2xl font-semibold tabular-nums"
                data-testid={`import-${String(label).split(" ")[0]?.toLowerCase()}`}
              >
                {value}
              </p>
            </div>
          ))}
        </div>
        {report.invalid.length > 0 && <InvalidList invalid={report.invalid} />}
        <div className="flex gap-2">
          <Button asChild>
            <Link href="/contacts">Ver contactos</Link>
          </Button>
          <Button
            variant="outline"
            onClick={() => {
              setReport(null);
              setParsed(null);
            }}
          >
            Importar otro archivo
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <label className="flex cursor-pointer flex-col items-center gap-2 rounded-lg border border-dashed p-8 text-center hover:bg-accent/50">
        <FileUp className="size-8 text-muted-foreground" />
        <span className="text-sm font-medium">
          {parsed ? parsed.fileName : "Elige un archivo CSV"}
        </span>
        <span className="text-xs text-muted-foreground">
          Con encabezados. Hasta {MAX_IMPORT_ROWS.toLocaleString("es-MX")} filas. Los teléfonos se
          normalizan a +52.
        </span>
        <input
          type="file"
          accept=".csv,text/csv"
          className="sr-only"
          data-testid="import-file"
          onChange={(e) => onFile(e.target.files?.[0])}
        />
      </label>

      {parsed && (
        <>
          <section className="space-y-3">
            <h2 className="font-semibold">1. Columnas</h2>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {IMPORT_FIELDS.map((field) => (
                <div key={field} className="space-y-1.5">
                  <Label htmlFor={`map-${field}`}>{IMPORT_FIELD_LABELS[field]}</Label>
                  <NativeSelect
                    id={`map-${field}`}
                    value={mapping[field] ?? ""}
                    data-testid={`map-${field}`}
                    onChange={(e) =>
                      setMapping((m) => ({ ...m, [field]: e.target.value || undefined }))
                    }
                  >
                    <option value="">— No importar —</option>
                    {parsed.headers.map((h) => (
                      <option key={h} value={h}>
                        {h}
                      </option>
                    ))}
                  </NativeSelect>
                </div>
              ))}
            </div>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={overwrite}
                onChange={(e) => setOverwrite(e.target.checked)}
              />
              Si el contacto ya existe, reemplazar sus datos con los del archivo (si no, solo se
              completan los campos vacíos).
            </label>
          </section>

          {preview && (
            <section className="space-y-3">
              <h2 className="font-semibold">2. Vista previa</h2>
              <p className="text-sm text-muted-foreground" data-testid="import-summary">
                {preview.contacts.length} contactos válidos · {preview.invalid.length} inválidos ·{" "}
                {preview.duplicatesInFile} repetidos en el archivo
              </p>
              <div className="overflow-x-auto rounded-md border">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Teléfono</TableHead>
                      <TableHead>Nombre</TableHead>
                      <TableHead className="hidden sm:table-cell">Email</TableHead>
                      <TableHead className="hidden sm:table-cell">Ciudad</TableHead>
                      <TableHead className="hidden md:table-cell">Etiquetas</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {preview.contacts.slice(0, 8).map((c) => (
                      <TableRow key={c.phoneE164}>
                        <TableCell>{formatPhone(c.phoneE164)}</TableCell>
                        <TableCell>{c.name ?? "—"}</TableCell>
                        <TableCell className="hidden sm:table-cell">{c.email ?? "—"}</TableCell>
                        <TableCell className="hidden sm:table-cell">{c.city ?? "—"}</TableCell>
                        <TableCell className="hidden md:table-cell">
                          {c.tags.join(", ") || "—"}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
              {preview.invalid.length > 0 && <InvalidList invalid={preview.invalid} />}
              <Button
                onClick={submit}
                disabled={pending || preview.contacts.length === 0}
                data-testid="import-submit"
              >
                {pending ? "Importando…" : `Importar ${preview.contacts.length} contactos`}
              </Button>
            </section>
          )}
        </>
      )}
    </div>
  );
}

function InvalidList({ invalid }: { invalid: { row: number; value: string; reason: string }[] }) {
  return (
    <details className="rounded-md border p-3 text-sm">
      <summary className="cursor-pointer font-medium">
        Filas con problemas ({invalid.length})
      </summary>
      <ul className="mt-2 max-h-48 space-y-1 overflow-y-auto text-muted-foreground">
        {invalid.slice(0, 200).map((i) => (
          <li key={i.row}>
            Fila {i.row}: {i.reason}
            {i.value && ` (“${i.value}”)`}
          </li>
        ))}
      </ul>
    </details>
  );
}
