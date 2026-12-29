/* Tallyveil. A read-only comparison of two exports from one service period.
   Money uses integer minor units. 900 million ticks per hour represents both
   whole seconds and six-place decimal hours without rounding. */
(function () {
  "use strict";
  const CSV = globalThis.TVCSV;
  const TICKS = 900000000n;
  const symbols = new Map([["£", "GBP"], ["$", "USD"], ["€", "EUR"]]);
  const own = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);
  const text = value => String(value ?? "").trim();
  const name = value => text(value).replace(/\s+/g, " ");
  const keyOf = value => name(value).toLowerCase();
  const statusKey = s => keyOf(s).replace(/[_.\s-]+/g, "");
  const timeOff = new Set(["false", "no", "0", "n", "nonbillable", "notbillable", "unbillable", "excluded", "internal"]);
  const timeOn = new Set(["true", "yes", "1", "y", "billable", "billed", "unbilled", "invoiced", "uninvoiced"]);
  const billOff = new Set(["draft", "void", "voided", "cancelled", "canceled", "deleted", "rejected", "unissued", "estimate", "proforma"]);
  const billOn = new Set(["paid", "unpaid", "sent", "open", "overdue", "outstanding", "approved", "issued",
    "authorised", "authorized", "due", "pastdue", "final", "finalised", "finalized", "partpaid",
    "partiallypaid", "partpaidinvoice", "paymentdue", "posted", "awaitingpayment", "pendingpayment"]);
  const issue = (arr, msg) => {
    if (arr.length < 20) arr.push(msg);
    else if (arr.length === 20) arr.push("Additional messages omitted. Correct the first rows and check again.");
  };


  // Compare calendar dates as written. Avoid interpreting ambiguous local
  // dates or converting a timestamp into the viewer's time zone.
  function calendarDay(v) {
    const m = /^(\d{4}-\d{2}-\d{2})(?:[T ](?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?(?:Z|[+-](?:[01]\d|2[0-3]):?[0-5]\d)?)?$/.exec(v);
    if (!m) return "";
    const t = Date.parse(m[1] + "T00:00:00Z");
    return Number.isFinite(t) && new Date(t).toISOString().slice(0,10) === m[1] ? m[1] : "";
  }

  function flagTiming(c) {
    const bills = c.lines.filter(l => l.kind === "bill" && !l.ignored);
    if (!bills.length || !c.timeCount) return;
    const dates = bills.map(l => calendarDay(l.date));
    if (dates.includes("")) {
      issue(c.warnings, "Timing check skipped. Every included invoice needs a valid YYYY-MM-DD date.");
      return;
    }
    const last = dates.reduce((a,b) => a > b ? a : b);
    let count = 0, hours = 0, skipped = 0;
    for (const line of c.lines) {
      if (line.kind !== "time" || line.ignored || !line.hours) continue;
      const created = calendarDay(line.created);
      if (!created) { skipped++; continue; }
      if (created > last) {
        line.afterInvoice = true;
        count++;
        hours += line.hours;
      }
    }
    if (skipped) issue(c.warnings, "Timing check skipped " + skipped + " time row(s) with missing or unclear creation dates.");
    if (count) c.timing = {last, count, hours:Number(hours.toFixed(8))};
  }

  function audit(input = {}) {
    const issues = [], warnings = [], clients = [];
    const report = {clients, issues, warnings};
    const currency = text(input.currency || "GBP").toUpperCase();
    const rules = input.rules || {};
    const ruleFor = key => own(rules, key) && rules[key] && typeof rules[key] === "object" ? rules[key] : {};
    if (!["GBP","USD","EUR"].includes(currency)) {
      issues.push("Choose GBP, USD or EUR for both exports.");
      return report;
    }
    const wrongCurrency = (tag, code) =>
      issue(issues, tag + " suggests " + text(code).slice(0, 20) + ". Use " + currency + " throughout or split the files by currency.");
    function checkMoneySymbol(raw, tag) {
      for (const sign of String(raw).match(/\p{Sc}/gu) || []) {
        if (symbols.get(sign) !== currency) { wrongCurrency(tag, sign); break; }
      }
    }
    function money(raw, tag, negative = false) {
      checkMoneySymbol(raw, tag);
      const n = CSV.decimal(raw);
      if (Math.abs(n) > 1e10 || (!negative && n < 0)) throw new Error("Amount or rate is out of range.");
      if (/\.\d{2}\d*[1-9]/.test(text(raw))) throw new Error("Use at most two decimal places for money.");
      return BigInt(Math.round(n * 100));
    }
    function duration(raw) {
      const n = CSV.hours(raw);
      if (n < 0 || n > 1e6) throw new Error("Use non-negative hours up to 1,000,000.");
      if (/\.\d{6}\d*[1-9]/.test(text(raw))) throw new Error("Use at most six decimal places for hours.");
      return BigInt(Math.round(n * Number(TICKS)));
    }
    const asHours = t => Number((Number(t) / Number(TICKS)).toFixed(9));
    const asMoney = cents => Number(cents) / 100;
    const roundCents = ticksTimesRate => (ticksTimesRate + TICKS / 2n) / TICKS;
    const totals = new Map();

    function bucket(key, label) {
      if (totals.has(key)) return totals.get(key);
      const rule = ruleFor(key);
      const c = {
        key, name:label, hours:0, billed:0, expected:0, gap:0, extras:0, rate:null,
        lines:[], issues:[], warnings:[], ignored:rule.ignore === true, timeCount:0, billCount:0
      };
      function option(field, label, parse, fallback) {
        if (!text(rule[field])) return fallback;
        try { return parse(rule[field], label); }
        catch (e) { issue(c.issues, label + " — " + e.message); return fallback; }
      }
      const a = {
        c, rule, ticks:0n, billed:0n, weighted:0n, rates:new Set(), missing:0,
        included:option("included", "Included hours", duration, 0n),
        carry:option("carry", "Carry-over hours", duration, 0n),
        fee:option("fee", "Base fee", money, 0n),
        override:option("rate", "Client rate", money, null)
      };
      totals.set(key, a);
      clients.push(c);
      return a;
    }

    for (const kind of ["time", "bill"]) {
      const bill = kind === "bill";
      const label = bill ? "Invoice" : "Timesheet";
      const part = input[kind] || {}, table = part.table || {}, map = part.map || {};
      const {headers, rows, lines} = table;
      if (!Array.isArray(headers) || !Array.isArray(rows) || !Array.isArray(lines) ||
          headers.length > 80 || rows.length < 1 || rows.length > 20000 || rows.length !== lines.length) {
        issues.push(label + " data must contain headers and between 1 and 20,000 rows.");
        continue;
      }
      const mapped = field => Number.isInteger(map[field]) && map[field] >= 0 && map[field] < headers.length;
      const numeric = bill ? "amount" : "hours";
      if (!mapped("client") || !mapped(numeric)) {
        issues.push(label + " data needs a client and " + (bill ? "net line amount." : "hours column."));
        continue;
      }
      const used = ["client", numeric, "status", "id", "note", "date", "currency"];
      if (!bill) used.push("rate", "created");
      const selected = used.filter(mapped).map(field => map[field]);
      if (new Set(selected).size !== selected.length) {
        issues.push(label + " columns cannot be used twice. Check the field mapping.");
        continue;
      }
      const currencyColumns = headers.map((h,i) => [statusKey(h), i])
        .filter(([h]) => /^(invoice|billable|rate|project|transaction|billing)?currency(code)?$/.test(h))
        .map(([,i]) => i);
      if (mapped("currency") && !currencyColumns.includes(map.currency)) currencyColumns.push(map.currency);
      const moneyIndex = map[bill ? "amount" : "rate"];
      if (Number.isInteger(moneyIndex) && moneyIndex >= 0) {
        const h = text(headers[moneyIndex]);
        checkMoneySymbol(h, label + " column");
        const code = /\b(GBP|USD|EUR|CAD|AUD|NZD|CHF|HKD|JPY|INR|CNY|SGD|ZAR)\b/i.exec(h);
        if (code && code[1].toUpperCase() !== currency) wrongCurrency(label + " column", code[1]);
      }
      const previous = new Map();
      for (let i = 0; i < rows.length; ++i) {
        const row = rows[i], at = lines[i], tag = label + " line " + at;
        if (!Array.isArray(row) || row.length !== headers.length || !Number.isInteger(at)) {
          issue(issues, label + " data has a malformed row near record " + (i + 1) + ".");
          continue;
        }
        const read = field => mapped(field) ? text(row[map[field]]) : "";
        const originalName = name(read("client"));
        const originalKey = keyOf(originalName);
        if (!originalKey) { issue(issues, tag + " has no client name."); continue; }
        for (const j of currencyColumns) {
          const code = text(row[j]).toUpperCase();
          if (code && (symbols.get(code) || code) !== currency) wrongCurrency(tag, code);
        }
        // Only a deliberate mapping may join differently named clients. Never
        // redirect timesheet rows or follow alias chains.
        const alias = bill ? keyOf(ruleFor(originalKey).alias) : "";
        const key = alias || originalKey;
        const a = bucket(key, originalName), c = a.c;
        const line = {
          kind, row:at, client:originalName, hours:0, rate:null, amount:0,
          note:read("note"), date:read("date"), created:bill ? "" : read("created"), ignored:"", id:read("id"), status:read("status")
        };
        c.lines.push(line);
        const status = statusKey(line.status);
        if ((bill ? billOff : timeOff).has(status)) {
          line.ignored = bill ? line.status + " invoice" : "Non-billable";
          continue;
        }
        if (mapped("status") && !(bill ? billOn : timeOn).has(status)) {
          issue(c.warnings, tag + " has " + (status ? "an unrecognised status" : "a blank status") + " and is included. Check its eligibility.");
        }

        const signature = JSON.stringify(row);
        const lookup = line.id ? "id:" + line.id : "row:" + signature;
        const first = previous.get(lookup);
        if (first) {
          const ref = tag + " repeats " + (line.id ? "the ID from " : "") + "line " + first.at;
          const split = first.signature !== signature;
          if (split && !input.keepDuplicates) {
            const conflict = ref + " with different values. Check that IDs are unique per line.";
            issue(c.issues, conflict);
            if (first.client !== c) issue(first.client.issues, conflict);
          }
          issue(c.warnings, ref + (input.keepDuplicates ? ". Both included." : ". Repeat excluded."));
          if (!input.keepDuplicates) { line.ignored = "Duplicate of line " + first.at; continue; }
        } else {
          previous.set(lookup, {at, client:c, signature});
        }
        try {
          if (bill) {
            const amount = money(read("amount"), tag, true);
            line.amount = asMoney(amount);
            if (amount < 0n) issue(c.warnings, tag + " reduces invoiced value. Check the credit belongs in this period.");
            a.billed += amount;
            c.billCount++;
          } else {
            const ticks = duration(read("hours"));
            const sourceRate = read("rate") || text(input.rate);
            let rate = a.override;
            if (rate === null && sourceRate) rate = money(sourceRate, tag);
            else if (rate !== null && read("rate")) checkMoneySymbol(read("rate"), tag);
            if (ticks && rate === null) a.missing++;
            if (rate !== null) {
              if (ticks) a.rates.add(rate);
              line.rate = asMoney(rate);
              line.amount = asMoney(roundCents(ticks * rate));
              a.weighted += ticks * rate;
            }
            line.hours = asHours(ticks);
            a.ticks += ticks;
            c.timeCount++;
          }
        } catch (e) {
          issue(c.issues, tag + " — " + e.message);
          line.ignored = "Invalid value";
        }
      }
    }

    let absolute = 0n;
    for (const a of totals.values()) {
      const {c, rule} = a;
      if (input.time?.map?.created >= 0 && input.bill?.map?.date >= 0) flagTiming(c);
      const allowance = a.included + a.carry;
      const extras = a.ticks > allowance ? a.ticks - allowance : 0n;
      if (!c.timeCount && !c.billCount && !c.issues.length) {
        c.ignored = true;
        issue(c.warnings, "No eligible rows for this client.");
      } else if (!c.timeCount) {
        issue(c.issues, "No matching billable time. Link the invoice name or exclude this client.");
      } else if (!c.billCount && rule.noBill !== true) {
        issue(c.issues, "No matching issued invoice. Link a client or confirm nothing was invoiced.");
      }
      const rate = a.rates.size === 1 ? a.rates.values().next().value : a.override;
      if (allowance && a.rates.size > 1) issue(c.issues, "Multiple rates with included hours. Set a single client rate for extra hours.");
      if (extras && a.missing) issue(c.issues, "A billable row has no rate. Enter a default rate or set a client rate.");
      // Round once per client. The gross time-row values are for inspection
      // only and do not allocate the retainer fee to individual time entries.
      const variable = allowance ? extras * (rate ?? 0n) : a.weighted;
      const expected = a.fee + roundCents(variable);
      const gap = expected - a.billed;
      c.rate = rate === null ? null : asMoney(rate);
      c.hours = asHours(a.ticks);
      c.extras = asHours(extras);
      c.expected = asMoney(expected);
      c.billed = asMoney(a.billed);
      c.gap = asMoney(gap);
      absolute += expected + (a.billed < 0n ? -a.billed : a.billed);
    }
    if (absolute > 1000000000000000n) issues.push("The combined value is too large. Audit a smaller set of clients.");
    if (!clients.length && !issues.length) issues.push("No client rows were found.");
    return report;
  }

  globalThis.TVEngine = { audit };
})();

