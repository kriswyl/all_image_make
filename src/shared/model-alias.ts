import { BANANA_3_MODELS } from "./banana-models.js";
import { seedreamModelLabel } from "./seedream.js";

function loose(value: string) {
  return value.toLowerCase().replace(/[\s\-_.]/g, "");
}

/** 匹配顺序：原别名、忽略分隔符、旧版序号别名、别名或原厂型号子串。 */
export function matchModelAlias<T extends { alias: string; model: string }>(candidates: readonly T[], hint?: string | null) {
  const normalized = hint?.trim().toLowerCase();
  if (!normalized) return undefined;
  // 旧画布把 HappyWan 保存为 wan 或 wan-N，精确别名优先于万相系列的子串匹配。
  const legacy = /^wan(?:-\d+)?$/.test(normalized) ? "happy" + normalized : undefined;
  const looseHint = loose(normalized);
  return candidates.find((item) => item.alias === normalized)
    ?? (legacy && !candidates.some(item => /^wan(?:-\d+)?$/.test(item.alias)) ? candidates.find(item => item.alias === legacy) : undefined)
    ?? candidates.find((item) => loose(item.alias) === looseHint)
    ?? candidates.find((item) => item.alias.replace(/-\d+$/, "") === normalized.replace(/-\d+$/, ""))
    ?? (/豆包|seedream/i.test(normalized) ? candidates.find((item) => {
      const label = seedreamModelLabel(item.model);
      return label && loose(label).includes(looseHint);
    }) : undefined)
    ?? candidates.find((item) => loose(item.alias).includes(looseHint) || loose(item.model).includes(looseHint));
}

type NamedModel = { alias: string; model: string };

export function modelNames(item: NamedModel) {
  const names = [item.alias, item.model];
  const label = seedreamModelLabel(item.model);
  if (label) names.push(label, label.replace(/^豆包 /, ""));
  if (item.model === BANANA_3_MODELS[0]) names.push("banana3", "nano banana 3");
  if (item.model === BANANA_3_MODELS[1]) names.push("banana3-c", "nano banana 3-c");
  return names;
}

export function modelKey(value: string) {
  return value.normalize("NFKC").toLowerCase().replace(/[\s_-]/g, "");
}

// 保留版本小数点和变体，不能靠渠道顺序决定同名型号。
export function strictModelMatch<T extends NamedModel>(items: readonly T[], key: string) {
  const name = key.trim().toLowerCase();
  if (!name) return;
  const exact = items.filter(i => i.alias.toLowerCase() === name || i.model.toLowerCase() === name);
  if (exact.length) return exact.length === 1 ? exact[0] : undefined;
  const normalized = modelKey(name);
  if (!normalized) return;
  const matches = items.filter(i => modelNames(i).some(v => modelKey(v) === normalized));
  return matches.length === 1 ? matches[0] : undefined;
}

// 只读“用 / 指定 / 模型：”后的名称，支持中英文混排，跳过素材名。
// 先按已知完整名称匹配，禁止把更长的版本或变体截成短型号。
export function requestedModels<T extends NamedModel>(items: readonly T[], text: string) {
  const requests: T[][] = [];
  const normalized = text.normalize("NFKC").toLowerCase();
  const standalone = items.filter(item => modelNames(item).some(name => name.toLowerCase() === normalized.trim()));
  if (standalone.length) return [standalone];
  for (const start of normalized.matchAll(/(?<![不禁勿别])(?:使用|选用|采用|指定|用|模型\s*:)\s*["“「]?/g)) {
    const rest = normalized.slice(start.index! + start[0].length);
    const phrase = rest.match(/^(?:豆包\s*)?[a-z0-9][a-z0-9_.-]*(?:\s+[a-z0-9][a-z0-9_.-]*){0,6}/)?.[0];
    if (!phrase || /\.(?:mp4|mov|webm|jpg|jpeg|png|webp|mp3|wav|pdf)\b/.test(phrase)) continue;
    const words = phrase.split(/\s+/);
    let found = false;
    for (let n = words.length; n > 0; n--) {
      if (n < words.length && /^(?:\d|pro\b|fast\b|mini\b|c\b)/.test(words[n]!)) continue;
      const key = modelKey(words.slice(0, n).join(" "));
      const hits = items.filter(item => modelNames(item).some(v => modelKey(v) === key));
      if (hits.length) {
        requests.push(hits);
        found = true;
        break;
      }
    }
    if (found) continue;
    const first = words[0]!;
    const family = items.filter(i => i.alias.startsWith(first + "-"));
    if (family.length && words.length === 1 && !/\d/.test(first)) requests.push(family);
    else if (family.length || /^(?:banana|nanobanana|gemini|seedance|sd|happywan|wan|seedream|kling|suno|tts|gptimage|minimax|grok)/.test(modelKey(phrase))) {
      const prefix = modelKey(phrase);
      const group = /^(seedance|sd\d|happywan|wan|kling|minimax)/.test(prefix) ? "video"
        : /^(suno|tts)/.test(prefix) ? "audio" : "image";
      if (items.some(i => "kind" in i && i.kind === group)) requests.push([]);
    }
  }
  return requests;
}
