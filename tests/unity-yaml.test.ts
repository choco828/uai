import { describe, expect, it } from "vitest";
import { parseUnityHierarchy } from "../src/core/porting/scanners/unity-yaml.js";

describe("parseUnityHierarchy", () => {
  it("GameObject と RectTransform から 3 階層のパスを作り、Transform も扱う", () => {
    const yaml = `--- !u!1 &1
GameObject:
  m_Name: Canvas
--- !u!224 &2
RectTransform:
  m_GameObject: {fileID: 1}
  m_Father: {fileID: 0}
--- !u!1 &3
GameObject:
  m_Name: Header
--- !u!4 &4
Transform:
  m_GameObject: {fileID: 3}
  m_Father: {fileID: 2}
--- !u!1 &5
GameObject:
  m_Name: TitleText
--- !u!224 &6
RectTransform:
  m_GameObject: {fileID: 5}
  m_Father: {fileID: 4}
`;
    expect(parseUnityHierarchy(yaml)).toEqual(["Canvas", "Canvas/Header", "Canvas/Header/TitleText"]);
  });

  it("循環参照や親が見つからない階層を除外する", () => {
    const yaml = `--- !u!1 &1
GameObject:
  m_Name: A
--- !u!224 &2
RectTransform:
  m_GameObject: {fileID: 1}
  m_Father: {fileID: 99}
`;
    expect(parseUnityHierarchy(yaml)).toEqual([]);
  });
});

describe("parseUnityHierarchy(stripped)", () => {
  it("ネストした prefab の stripped ドキュメントがあっても階層を作れる", () => {
    const yaml = `--- !u!1 &1
GameObject:
  m_Name: Canvas
--- !u!224 &2
RectTransform:
  m_GameObject: {fileID: 1}
  m_Father: {fileID: 0}
--- !u!224 &9 stripped
RectTransform:
  m_CorrespondingSourceObject: {fileID: 100}
--- !u!1 &3
GameObject:
  m_Name: Title
--- !u!224 &4
RectTransform:
  m_GameObject: {fileID: 3}
  m_Father: {fileID: 2}
`;
    expect(parseUnityHierarchy(yaml)).toContain("Canvas/Title");
  });
});
