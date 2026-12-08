/**
 * Locate a part on the mechanic's own photo of the engine bay (Claude vision + structured output).
 * The box is approximate: the UI says so and asks the mechanic to confirm by eye.
 */
import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { z } from "zod";
import { PANELS, STATES, type BodyMap, type PanelState } from "../analysis/body";

const Located = z.object({
  found: z.boolean(),
  /** box in fractions of the image width/height, origin top-left */
  x: z.number(),
  y: z.number(),
  w: z.number(),
  h: z.number(),
  confidence: z.number(),
  note_ar: z.string(),
  note_fr: z.string(),
});
export type LocatedPart = z.infer<typeof Located>;

/** Downscale a photo in the browser so uploads stay small and fast (long side ≤ 1568 px). */
export async function photoToJpeg(file: File, maxSide = 1568): Promise<{ data: string; url: string; w: number; h: number }> {
  const bmp = await createImageBitmap(file);
  const k = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
  const w = Math.round(bmp.width * k);
  const h = Math.round(bmp.height * k);
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  canvas.getContext("2d")!.drawImage(bmp, 0, 0, w, h);
  const url = canvas.toDataURL("image/jpeg", 0.85);
  return { data: url.split(",")[1], url, w, h };
}

export async function locatePart(apiKey: string, jpegBase64: string, part: { ar: string; fr: string }, car: string): Promise<LocatedPart> {
  const client = new Anthropic({ apiKey, dangerouslyAllowBrowser: true });
  const res = await client.beta.messages.parse({
    model: "claude-opus-5-5",
    max_tokens: 16000,
    thinking: { type: "adaptive" },
    output_config: { effort: "high", format: betaZodOutputFormat(Located) },
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    messages: [
      {
        role: "user",
        content: [
          { type: "image", source: { type: "base64", media_type: "image/jpeg", data: jpegBase64 } },
          {
            type: "text",
            text:
              `Photo prise par un mécanicien dans un atelier. Véhicule : ${car || "inconnu"}.\n` +
              `Repère sur la photo la pièce : « ${part.fr} » (${part.ar}).\n` +
              `Renvoie un cadre (x, y, w, h) en fractions de la largeur/hauteur de l'image (origine en haut à gauche) qui entoure la pièce. ` +
              `Si la pièce n'est pas visible (cachée, hors cadre, photo floue), mets found=false et explique où regarder ou comment reprendre la photo. ` +
              `confidence entre 0 et 1. note_ar en arabe simple, note_fr en français, une ou deux phrases chacune. N'invente pas : si tu hésites entre deux pièces, dis-le.`,
          },
        ],
      },
    ],
  });
  if (res.stop_reason === "refusal") throw new Error("تعذّر تحليل الصورة.");
  const out = res.parsed_output;
  if (!out) throw new Error("لم يُرجع النموذج نتيجة صالحة.");
  const clamp = (v: number) => Math.max(0, Math.min(1, v));
  return { ...out, x: clamp(out.x), y: clamp(out.y), w: clamp(out.w), h: clamp(out.h), confidence: clamp(out.confidence) };
}


/** Free-form body description → panel states, for descriptions the local parser could not fully read. */
export async function parseBodyAI(apiKey: string, text: string): Promise<BodyMap> {
  const Out = z.object({
    panels: z.array(z.object({ panel: z.enum(PANELS.map((p) => p.id) as [string, ...string[]]), state: z.enum(STATES.map((s) => s.id) as [PanelState, ...PanelState[]]) })),
  });
  const client = new Anthropic({ apiKey, dangerouslyAllowBrowser: true });
  const res = await client.beta.messages.parse({
    model: "claude-opus-5-5",
    max_tokens: 8000,
    thinking: { type: "adaptive" },
    output_config: { effort: "low", format: betaZodOutputFormat(Out) },
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    messages: [
      {
        role: "user",
        content:
          "Un mécanicien algérien décrit l'état de la carrosserie (arabe, darija ou français). Gauche = côté conducteur.\n" +
          "Panneaux possibles : " + PANELS.map((p) => `${p.id} (${p.fr} / ${p.ar})`).join(", ") + ".\n" +
          "États : original, repainted (repeint/مبنتر), putty (mastic/معجون), replaced (remplacé/مبدّل), dent (bosse/مضروب), scratch (rayure/مخدوش).\n" +
          "Ne renvoie que les panneaux mentionnés. Description :\n" + text,
      },
    ],
  });
  if (res.stop_reason === "refusal" || !res.parsed_output) throw new Error("تعذّر تحليل الوصف.");
  const map: BodyMap = {};
  for (const x of res.parsed_output.panels) map[x.panel] = x.state;
  return map;
}
