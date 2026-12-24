//! Writing tables as Excel workbooks.
use og_core::*;
use rust_xlsxwriter::{Workbook, XlsxError};
use serde::Deserialize;

#[derive(Deserialize)]
struct Sheet { name: String, rows: Vec<Vec<Value>> }
fn plain(e: XlsxError) -> Error { match e {
    XlsxError::RowColumnLimitError => Error::new("This table is too big for Excel, which holds 1,048,576 rows and 16,384 columns. Save it as CSV instead."),
    XlsxError::MaxStringLengthExceeded => Error::new("One cell holds more than 32,767 characters, the most Excel allows. Save it as CSV instead."),
    e => Error::new(format!("The workbook could not be made: {e}.")) } }
/// The input is JSON: `[{ name, rows: [[cell, …], …] }]`. Numbers become number cells, text stays text, and empty cells stay empty.
pub fn write(ctx: &Ctx, _: Value, files: Vec<Input>) -> Result<Reply> {
    let Some(f) = files.into_iter().next() else { bail!("There is no table to save.") }; let sheets: Vec<Sheet> = serde_json::from_slice(&f.bytes()?)?; let mut b = Workbook::new();
    let total: usize = sheets.iter().map(|s| s.rows.len()).sum(); let mut done = 0;
    for s in &sheets {
        let w = b.add_worksheet(); w.set_name(&s.name).map_err(plain)?;
        for (r, row) in s.rows.iter().enumerate() {
            if r % 500 == 0 { ctx.check()?; ctx.progress(done as f32 / total.max(1) as f32, "Writing rows"); } done += 1; let r = u32::try_from(r).map_err(|_| plain(XlsxError::RowColumnLimitError))?;
            for (c, v) in row.iter().enumerate() { let c = u16::try_from(c).map_err(|_| plain(XlsxError::RowColumnLimitError))?; match v { Value::Number(n) => { w.write_number(r, c, n.as_f64().unwrap_or(0.0)).map_err(plain)?; } Value::Bool(x) => { w.write_boolean(r, c, *x).map_err(plain)?; } Value::Null => {} v => { let t = v.as_str().map(String::from).unwrap_or_else(|| v.to_string()); if !t.is_empty() { w.write_string(r, c, t).map_err(plain)?; } } } }
        }
    }
    Ok(Reply::file(OutFile::new("table.xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", b.save_to_buffer().map_err(plain)?)))
}
