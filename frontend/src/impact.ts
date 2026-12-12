// Environmental impact ESTIMATES. Counts come from /api/stats (measured); every mass and CO2 value below is a
// public figure, always shown with the word "estimation" and its source (dashboard CO₂ tile, kiosk line).
// CO2 factors checked in the ADEME report itself (Bilan national du recyclage 2012-2021, net results for 2021).
import type { Category, Stats } from "./model";

export type Source = { id: number; label: string; url: string };

export const SOURCES: Source[] = [
  { id: 1, label: "Citeo, taux de refus moyen national des centres de tri (repris par Pays de Montbéliard Agglomération, 2025)",
    url: "https://www.agglo-montbeliard.fr/actualites/actualite/a-partir-du-2-juin-renforcement-des-regles-de-collectes" },
  { id: 2, label: "ADEME, Bilan national du recyclage 2012-2021, p. 105 : 2 702 kg éq. CO₂ évités par tonne de plastique recyclé (2021)",
    url: "https://www.actu-environnement.com/media/pdf/news-43668-bilan-recyclage-2021.pdf" },
  { id: 3, label: "ADEME, Bilan national du recyclage 2012-2021, p. 26 et 35 : 1 578 kg éq. CO₂ évités par tonne de métaux ferreux, 6 407 kg pour l'aluminium (2021)",
    url: "https://www.actu-environnement.com/media/pdf/news-43668-bilan-recyclage-2021.pdf" },
  { id: 4, label: "Bouteille PET de 50 cl : 11 à 18 g selon les modèles (étude d'éco-conception des emballages de boissons)",
    url: "https://www.eco-conception.fr/data/sources/users/2132/71170synthesereutilisationemballageschrvf.pdf" },
  { id: 5, label: "Canette en aluminium de 33 cl : 14 g (Rinkiin, poids des emballages consignés)",
    url: "https://rinkiin.fi/en/packaging-weights/" },
];

/** Share of what lands in French yellow bins that sorting centres reject (source 1). */
export const REJECT_RATE = 0.24;

type Factor = { item: string; itemGrams: number; massSource: number; co2KgPerTonne: number; co2Source: number };

/** Per-bin assumptions. Paper-cardboard and other are absent on purpose: no reliable item mass was found for
 *  paper (and its CO2 benefit is small, 84 kg/t, and was a net cost in the report's previous edition), and "other" is not recycled. */
export const FACTORS: Partial<Record<Category, Factor>> = {
  // 15 g: middle of the 11-18 g range for a 50 cl bottle, the most common single item deposited.
  plastic: { item: "une petite bouteille", itemGrams: 15, massSource: 4, co2KgPerTonne: 2702, co2Source: 2 },
  // The metal bin mixes aluminium cans and steel tins: the ferrous factor is the lower, cautious one.
  metal: { item: "une canette", itemGrams: 14, massSource: 5, co2KgPerTonne: 1578, co2Source: 3 },
};

export type BinImpact = { category: Category; items: number; grams: number | null; co2Grams: number | null };

/** Estimated material and CO2 for one bin. Unknown factors give null, never zero. */
export function binImpact(category: Category, items: number): BinImpact {
  const f = FACTORS[category];
  if (!f) return { category, items, grams: null, co2Grams: null };
  const grams = items * f.itemGrams;
  return { category, items, grams, co2Grams: (grams * f.co2KgPerTonne) / 1000 }; // kg/t == g/kg
}

/** Impact of all sorted deposits. Only `sorted_by_bin` counts: uncertain and error cycles never reach a bin. */
export function impactOf(stats: Stats | null) {
  const bins = (["plastic", "paper_cardboard", "metal"] as const).map((c) => binImpact(c, stats?.sorted_by_bin[c] ?? 0));
  return {
    bins,
    recycledItems: bins.reduce((n, b) => n + b.items, 0),
    grams: bins.reduce((n, b) => n + (b.grams ?? 0), 0),
    co2Grams: bins.reduce((n, b) => n + (b.co2Grams ?? 0), 0),
  };
}

/** Grams below 1 kg, then kg with one decimal, French formatting. Pass `unit` to keep the same one while a figure counts up. */
export function fmtMass(grams: number, unit: "g" | "kg" = grams < 1000 ? "g" : "kg"): { value: string; unit: "g" | "kg" } {
  if (unit === "g") return { value: Math.round(grams).toLocaleString("fr-FR"), unit: "g" };
  return { value: (grams / 1000).toLocaleString("fr-FR", { minimumFractionDigits: 1, maximumFractionDigits: 1 }), unit: "kg" };
}

/** Kiosk line after a deposit; null when this bin has no CO2 estimate. It speaks of a typical item: the bin does not
 *  weigh the deposit, and the item's mass is our assumption, so neither is credited to this deposit or to the ADEME. */
export function depositLine(category: string | null | undefined): string | null {
  const f = category ? FACTORS[category as Category] : undefined;
  if (!f) return null;
  const g = (f.itemGrams * f.co2KgPerTonne) / 1000;
  return `Recycler ${f.item} évite environ ${g.toLocaleString("fr-FR", { maximumFractionDigits: 0 })}\u00a0g\u00a0de\u00a0CO₂ (estimation).`;
}
