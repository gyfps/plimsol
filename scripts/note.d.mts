export function facts(a: any): Record<string, string>;
export function template(a: any): string;
export function numbersIn(s: string): string[];
export function grounded(text: string, f: Record<string, string>): { ok: boolean; bad: string[] };
export function write(a: any, opts?: { token?: string; model?: string }): Promise<{ text: string; by: string }>;
export function push(topic: string, msg: { title: string; text: string; level: string; click?: string }): Promise<void>;
