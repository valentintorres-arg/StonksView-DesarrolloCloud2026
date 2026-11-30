// Etiquetas por lote (issue #109). Se escriben como #hashtags dentro de las
// notas del lote ("Compra para el retiro #largo-plazo"), así no hace falta una
// columna nueva: las notas ya se guardan y se editan. Sin mayúsculas ni
// acentos para que #Retiro y #retiro sean la misma etiqueta.

const TAG_RE = /#([\p{L}\p{N}_-]{1,30})/gu;

export const normalizeTag = (tag: string) =>
  tag
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();

export function extractTags(notes: string | null | undefined): string[] {
  if (!notes) return [];
  return [...new Set([...notes.matchAll(TAG_RE)].map((m) => normalizeTag(m[1]!)))];
}

// Las notas sin los hashtags, para mostrarlas aparte de las etiquetas.
export function notesWithoutTags(notes: string | null | undefined): string {
  return (notes ?? "").replace(TAG_RE, "").replace(/\s{2,}/g, " ").trim();
}

// Todas las etiquetas de un conjunto de notas, ordenadas por uso.
export function tagCounts(notes: Array<string | null | undefined>): Array<{ tag: string; count: number }> {
  const counts = new Map<string, number>();
  for (const n of notes) for (const tag of extractTags(n)) counts.set(tag, (counts.get(tag) ?? 0) + 1);
  return [...counts.entries()].map(([tag, count]) => ({ tag, count })).sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag));
}
