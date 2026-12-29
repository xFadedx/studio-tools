/* Tallyveil's local CSV reader and writer. No external dependencies or file access. */
(function () {
  "use strict";
  const fail = message => { throw new Error(message); };
  const rowLimit = 20000, columnLimit = 80;
  const eol = c => c === "\n" || c === "\r";

  // Only inspect the first nonblank record. Commas inside a quoted label
  // cannot turn a tab- or semicolon-separated export into a comma file.
  function delimiter(text) {
    let quoted = false, seen = false, separator = "";
    for (let i = 0; i < text.length; ++i) {
      const c = text[i];
      if (c === '"') {
        seen = true;
        if (quoted && text[i + 1] === '"') ++i;
        else quoted = !quoted;
      } else if (!quoted && eol(c)) {
        if (seen) break;
        separator = "";
      } else if (!quoted && (c === "," || c === ";" || c === "\t")) {
        if (separator && c !== separator) {
          fail("The header mixes separators. Use one separator throughout and quote labels containing commas, semicolons or tabs.");
        }
        separator = c;
        if (c !== "\t") seen = true;
      } else if (c.trim()) seen = true;
    }
    return separator || ",";
  }

  function parse(str) {
    if (typeof str !== "string") fail("Choose a text CSV file.");
    const text = str.replace(/^\uFEFF/, "");
    if (text.includes("\0") || text.includes("\uFFFD")) {
      fail("The file contains unreadable characters. Export it as a UTF-8 CSV and try again.");
    }
    const sep = delimiter(text);
    const rows = [], lines = [];
    let headers, line = 1, i = 0;
    function nextLine() {
      if (text[i] === "\r" && text[i + 1] === "\n") ++i;
      ++line;
      ++i;
    }
    while (i < text.length) {
      const start = line;
      const fields = [];
      while (true) {
        if (fields.length >= columnLimit) fail("Line " + start + " has more than 80 columns. Check the separator or export fewer columns.");
        if (text[i] === '"') {
          const begin = ++i;
          while (i < text.length) {
            if (text[i] === '"') {
              if (text[i + 1] !== '"') break;
              i += 2;
            } else if (eol(text[i])) nextLine();
            else ++i;
          }
          if (i === text.length) fail("A quoted cell starting in the row on line " + start + " has no closing quote.");
          fields.push(text.slice(begin, i).replace(/""/g, '"'));
          ++i;
          if (i < text.length && text[i] !== sep && !eol(text[i])) {
            fail("Unexpected character after a closing quote on line " + line + ". Check the cell and separator.");
          }
        } else {
          const begin = i;
          while (i < text.length && text[i] !== sep && !eol(text[i])) {
            if (text[i] === '"') fail("Unexpected quote on line " + line + ". Enclose the cell in quotes and double any quotes inside it.");
            ++i;
          }
          fields.push(text.slice(begin, i));
        }
        if (text[i] !== sep) break;
        ++i;
      }
      if (i < text.length) nextLine();
      if (fields.every(s => !s.trim())) continue;
      if (!headers) {
        headers = fields.map(s => s.trim());
        const keys = new Set();
        headers.forEach((h, j) => {
          if (!h) fail("Column " + (j + 1) + " has no header. Give every column a unique name.");
          const key = h.normalize("NFKC").toLowerCase().replace(/\s+/g, " ");
          if (keys.has(key)) fail("Column " + (j + 1) + " repeats an earlier header. Give each column a unique name.");
          keys.add(key);
        });
      } else {
        if (fields.length !== headers.length) {
          fail("Line " + start + " has " + fields.length + " columns. Expected " + headers.length + ". Check the separator and quote values containing it.");
        }
        if (rows.length >= rowLimit) fail("This file has more than 20,000 data rows. Export a shorter billing period.");
        rows.push(fields);
        lines.push(start);
      }
    }
    if (!headers) fail("This file is empty. Include headers and at least one data row.");
    if (!rows.length) fail("This file has headers but no data rows.");
    return { headers, rows, lines };
  }

  function checked(n) {
    if (!Number.isFinite(n) || Math.abs(n) > Number.MAX_SAFE_INTEGER) fail("This number is too large.");
    return n;
  }
  function decimal(value) {
    if (typeof value === "number") return checked(value);
    let s = String(value ?? "").trim();
    if (!s) fail("A number is missing.");
    if (s.length > 128) fail("This number is too long.");
    const accounting = s.startsWith("(") && s.endsWith(")");
    if (accounting) s = s.slice(1, -1).trim();
    // The numeric part uses a dot for fractions. Never strip punctuation
    // until the grouping has been checked.
    const match = /^(?:([+-])?\s*[£$€]?|[£$€]\s*([+-]))\s*((?:(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?|\.\d+))$/.exec(s);
    if (!match || (accounting && (match[1] || match[2]))) {
      fail("Use a number such as 1250.50 or 1,250.50 with a dot for decimals.");
    }
    const sign = accounting || (match[1] || match[2]) === "-" ? -1 : 1;
    return checked(sign * Number(match[3].replace(/,/g, "")));
  }
  function hours(value) {
    const s = String(value ?? "").trim();
    if (!s.includes(":")) {
      if (/[£$€]/.test(s)) fail("Enter hours without a currency symbol.");
      return decimal(value);
    }
    const m = /^([+-]?)(\d+):([0-5]\d)(?::([0-5]\d))?$/.exec(s);
    if (!m) fail("Enter decimal hours, H:MM or H:MM:SS.");
    return checked((m[1] === "-" ? -1 : 1) * (+m[2] + +m[3] / 60 + +(m[4] || 0) / 3600));
  }

  function encode(rows) {
    const cell = v => {
      if (typeof v === "number") return String(checked(v));
      let s = String(v ?? "");
      // Quoting a CSV field alone does not prevent a spreadsheet from
      // evaluating the cell as a formula. Only trust numeric JS values.
      if (/^[\s\p{Cf}\p{Cc}]*[=+@\-]/u.test(s.normalize("NFKC")) || /^[\r\n\t]/.test(s)) s = "'" + s;
      return '"' + s.replace(/"/g, '""') + '"';
    };
    return rows.map(row => row.map(cell).join(",")).join("\r\n") + "\r\n";
  }

  // Prefer an exact descriptive label over a generic column in the same
  // file. Guesses are suggestions only. An invoice can span several lines.
  function guess(headers, kind) {
    const bill = kind === "bill";
    function key(s) {
      return s.toLowerCase().normalize("NFKC")
        .replace(/\b(?:gbp|usd|eur|cad|aud)\b/g, "")
        .replace(/[^a-z0-9]/g, "");
    }
    const keys = headers.map(key);
    const column = labels => {
      for (const label of labels.split("|")) {
        const index = keys.indexOf(label);
        if (index !== -1) return keys.lastIndexOf(label) === index ? index : -1;
      }
      return -1;
    };
    return {
      ...(bill ? {} : {created: column("entrycreatedat|timeentrycreatedat|createdat|createddate|datecreated|entrycreated|loggedat|datelogged")}),
      client: column("clientname|client|customername|customer|contactname|contact|companyname|company|organisationname|organizationname|accountname|account|invoiceclient|billto"),
      hours: column(bill
        ? "billedhours|invoicedhours|hoursbilled|hoursinvoiced|hours|quantity|qty|lineitemquantity|units|duration"
        : "billablehours|hoursdecimal|decimalhours|durationdecimal|trackedhours|hourstracked|hoursworked|hours|durationhmmss|durationhhmmss|durationhmm|durationhhmm|duration|timehours|totalhours|time"),
      rate: column("billablerate|hourlyrate|billablehourlyrate|billingrate|billingrateperhour|rateperhour|hourrate|rate|unitprice|unitamount|lineitemunitamount|priceperhour"),
      amount: column(bill
        ? "linesubtotal|lineitemsubtotal|linenettotal|netlineamount|lineamount|lineitemamount|linetotal|netamount|amountexcludingtax|amountextax|amountexvat|subtotal|nettotal|amount|total"
        : "billableamount|billabletotal|billablevalue|billableamountbeforetax|amount|value"),
      id: column(bill ? "invoicelineid|invoicelineitemid|lineitemid|lineid|rowid" : "timeentryid|timesheetentryid|timeid|timesheetid|entryid|rowid"),
      status: column(bill ? "invoicestatus|status|paymentstatus" : "billable|isbillable|billableyn|billableyesno|billablestatus|billableflag"),
      note: column("description|notes|note|linedescription|lineitemdescription|taskdescription|timedescription|projectname|project|task|memo|details|itemdescription|item"),
      date: column(bill ? "invoicedate|issuedate|dateissued|date|billdate" : "date|entrydate|workdate|startdate|timesheetdate|spentdate")
    };
  }
  globalThis.TVCSV = { parse, decimal, hours, encode, guess };
})();
