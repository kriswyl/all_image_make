// @vitest-environment jsdom
import React, { act } from "react";
(globalThis as unknown as Record<string, boolean>).IS_REACT_ACT_ENVIRONMENT = true;
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { HomeHeading, Inspiration } from "../src/client/chat/CreationHome";

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

it("对话首页用克制的标题与八张无字作品图铺开，不再有类别胶囊、文字标签与翻页", () => {
  const insert = vi.fn();
  act(() => { root.render(<><HomeHeading/><Inspiration insert={insert}/></>); });

  // 页眉只留标题与一句说明，不放装饰性插画
  expect(host.querySelector(".creation-heading h1")?.textContent).toBe("今天，想创作什么？");
  expect(host.querySelector(".creation-heading .creation-sub")?.textContent).toContain("从一句话开始");
  expect(host.querySelector(".creation-heading svg")).toBeNull();

  // 灵感区没有任何文字：无快捷类别胶囊、无标题/计数/翻页箭头、无卡片名称与小字
  expect(host.querySelector(".creation-modes")).toBeNull();
  expect(host.querySelector(".creation-caption")).toBeNull();
  expect(host.querySelector(".fold-title, .fold-sub, .fold-meta")).toBeNull();
  expect(host.querySelector(".creation-inspire")?.textContent).toBe("");

  // 八张作品图一次铺开，卡片只承载图片与悬停时的图标按钮
  const cards = [...host.querySelectorAll<HTMLButtonElement>(".fold-card")];
  expect(cards).toHaveLength(8);
  expect(cards.map(card => card.querySelector("img")?.getAttribute("src"))).toEqual([
    "/inspiration/insp-01-coast.webp", "/inspiration/insp-02-moon.webp",
    "/inspiration/insp-03-arch.webp", "/inspiration/insp-04-jazz.webp",
    "/inspiration/insp-05-void.webp", "/inspiration/insp-06-dunes.webp",
    "/inspiration/insp-07-greenhouse.webp", "/inspiration/insp-08-neon.webp",
  ]);
  expect(cards.every(card => card.querySelector(".fold-use")?.textContent === "")).toBe(true);
  expect(cards.map(card => card.getAttribute("aria-label"))).toEqual([
    "使用灵感：风的形状", "使用灵感：月光海岸", "使用灵感：赤丘之境", "使用灵感：午夜独奏",
    "使用灵感：留白之境", "使用灵感：穿过沙海", "使用灵感：日出前奏", "使用灵感：深夜电台",
  ]);
  expect(cards[0]!.getAttribute("data-prompt")).toContain("海崖");

  // 点击任意一张只填对应草稿
  act(() => cards[7]!.click());
  expect(insert).toHaveBeenCalledWith(expect.stringContaining("深夜电台"));
});
