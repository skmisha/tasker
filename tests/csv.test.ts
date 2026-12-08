import { test } from "node:test";
import assert from "node:assert/strict";
import { CSV_TEMPLATE, csvCell, parseItemsCsv, splitCsv } from "@/lib/csv";

const brief = (t: string) => parseItemsCsv(t).rows.map((r) => `${r.title}|${r.type}|${r.mode}|${r.quantity ?? ""}|${r.notes}${r.problems.length ? "|!" + r.problems.join(";") : ""}`);

test("splitCsv: quotes, escaped quotes, newlines inside quotes, CRLF, BOM, blank lines", () => {
  const { cells } = splitCsv('﻿a,"b, with comma","say ""hi"""\r\n\r\nx,"line1\nline2",z\r\n');
  assert.deepEqual(cells, [["a", "b, with comma", 'say "hi"'], ["x", "line1\nline2", "z"]]);
});

test("delimiter autodetect: comma, semicolon (Excel in many locales), tab", () => {
  assert.equal(splitCsv("a;b;c\n1;2;3").delimiter, ";");
  assert.equal(splitCsv("a\tb\tc").delimiter, "\t");
  assert.equal(splitCsv("a,b,c").delimiter, ",");
  assert.equal(splitCsv("just one column").delimiter, ",");
  assert.equal(splitCsv('"a;b",c,d').delimiter, ","); // a ; inside quotes does not count
});

test("the bundled template parses cleanly", () => {
  const r = parseItemsCsv(CSV_TEMPLATE);
  assert.equal(r.header, true);
  assert.equal(r.rows.length, 5);
  assert.ok(r.rows.every((x) => x.problems.length === 0));
  assert.deepEqual(brief(CSV_TEMPLATE), [
    "Tent|buy|per_person||",
    "Sleeping bag|buy|per_person||",
    "Book the campsite|task|single||Before Friday",
    "Gas stove|buy|single||",
    "Drinking water (litres)|buy|quantity|12|",
  ]);
});

test("no header: one column = titles; several columns = title, kind, who, amount, note", () => {
  assert.deepEqual(brief("Tent\nStove\n\nPot\n"), ["Tent|buy|single||", "Stove|buy|single||", "Pot|buy|single||"]);
  assert.deepEqual(brief("Water,bring,split,10,cold\nBook,task,one,,"), ["Water|buy|quantity|10|cold", "Book|task|single||"]);
});

test("headers: any order, case, English and Russian, extra columns ignored", () => {
  assert.deepEqual(brief("Кто;Название;Количество;Тип;Лишнее\nкаждый;Палатка;;принести;x\nсделать;Бронь;;задача;y"), [
    "Палатка|buy|per_person||",
    "Бронь|task|single|||!Unknown “who” value “сделать” (use one, everyone or split)",
  ]);
  assert.deepEqual(brief("NAME , Qty\nWater, 5\nMilk, 2 litres"), ["Water|buy|quantity|5|", "Milk|buy|quantity|2|"]);
});

test("amount without 'who' means split; who=split needs an amount; amount ignored for others", () => {
  assert.deepEqual(brief("title,who,amount\nA,,4\nB,split,\nC,everyone,3\nD,one,9"), [
    "A|buy|quantity|4|",
    "B|buy|quantity|||!Split items need an amount",
    "C|buy|per_person||",
    "D|buy|single||",
  ]);
});

test("problems are reported per row and do not hide the good rows", () => {
  const rows = parseItemsCsv("title,kind,amount\nOk,bring,\n,bring,\nBad kind,wizard,\nBad amount,bring,lots\nZero,bring,0\n" + "x".repeat(121) + ",bring,").rows;
  assert.equal(rows[0].problems.length, 0);
  assert.deepEqual(rows[1].problems, ["Missing title"]);
  assert.match(rows[2].problems[0], /Unknown kind “wizard”/);
  assert.match(rows[3].problems[0], /not a positive number/);
  assert.match(rows[4].problems[0], /not a positive number/);
  assert.match(rows[5].problems[0], /longer than 120/);
  assert.equal(rows[1].line, 3);
  assert.equal(rows[5].line, 7);
});

test("limits and empties", () => {
  assert.equal(parseItemsCsv("").rows.length, 0);
  assert.equal(parseItemsCsv("   \n  \n").rows.length, 0);
  const big = parseItemsCsv(Array.from({ length: 250 }, (_, i) => `Item ${i}`).join("\n"));
  assert.equal(big.rows.length, 200);
  assert.equal(big.tooMany, true);
});

test("export cell: quoting and spreadsheet-formula defusing", () => {
  assert.equal(csvCell("plain"), "plain");
  assert.equal(csvCell('say "hi", ok'), '"say ""hi"", ok"');
  assert.equal(csvCell("=HYPERLINK(\"x\")"), "\"'=HYPERLINK(\"\"x\"\")\"");
  assert.equal(csvCell("-1+2"), "'-1+2");
  assert.equal(csvCell(null), "");
  assert.equal(csvCell(12), "12");
  assert.equal(csvCell("a;b"), '"a;b"');
});
