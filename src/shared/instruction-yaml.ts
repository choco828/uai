import type { Instruction } from "../core/instructions.js";

const quote = (value: string): string => JSON.stringify(value);

export function instructionToYaml(ins: Instruction): string {
  const lines = [
    `id: ${quote(ins.id)}`,
    `status: ${quote(ins.status)}`,
    `instruction: ${quote(ins.comment)}`,
    `screen: ${quote(ins.screen)}`,
    `device: ${quote(ins.device)}`,
    `pane: ${quote(ins.pane)}`,
    `rect: [${ins.rect.join(", ")}]`
  ];
  if (ins.edit) {
    lines.push(`edit: ${JSON.stringify(ins.edit)}`);
  }
  if (ins.elements.length) {
    lines.push("elements:");
    for (const element of ins.elements) {
      const fields: string[] = [];
      if (element.id) fields.push(`id: ${quote(element.id)}`);
      if (element.target) fields.push(`target: ${quote(element.target)}`);
      fields.push(`tag: ${quote(element.tag)}`);
      if (element.text) fields.push(`text: ${quote(element.text)}`);
      fields.push(`box: [${element.box.join(", ")}]`);
      const entries = Object.entries(element.style);
      if (entries.length) fields.push(`style: {${entries.map(([key, value]) => `${key}: ${quote(value)}`).join(", ")}}`);
      lines.push(`  - ${fields[0]}`);
      for (const field of fields.slice(1)) lines.push(`    ${field}`);
    }
  }
  return lines.join("\n");
}

export function instructionsToYaml(list: Instruction[]): string {
  return list.map(instructionToYaml).join("\n---\n");
}
