// Copyright 2026 Blockchain AI Sentinel contributors
//
// Licensed under the Apache License, Version 2.0 (the "License");
// you may not use this file except in compliance with the License.
// You may obtain a copy of the License at
//
//     http://www.apache.org/licenses/LICENSE-2.0
//
// Unless required by applicable law or agreed to in writing, software
// distributed under the License is distributed on an "AS IS" BASIS,
// WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
// See the License for the specific language governing permissions and
// limitations under the License.

//! CSV transfer ingestion shared by the console Batch Upload panel and the
//! user batch page.
//!
//! The old parser silently dropped any row it could not understand, so an
//! operator could paste 20 rows, see "batch accepted", and only 17 transfers
//! existed. Every rejected line is now reported with its line number and a
//! reason, and the UI blocks submission while any row is invalid.

use serde_json::Value;

#[derive(Debug, Clone, PartialEq)]
pub struct CsvRow {
    /// 1-based line number in the pasted text.
    pub line: usize,
    pub from_address: String,
    pub to_address: String,
    pub amount_eth: f64,
}

#[derive(Debug, Clone, PartialEq)]
pub struct CsvIssue {
    pub line: usize,
    pub reason: String,
    pub raw: String,
}

#[derive(Debug, Clone, Default, PartialEq)]
pub struct CsvParse {
    pub rows: Vec<CsvRow>,
    pub issues: Vec<CsvIssue>,
    /// Non-blank, non-comment lines seen. A header row is not counted.
    pub data_lines: usize,
}

impl CsvParse {
    pub fn is_empty(&self) -> bool {
        self.data_lines == 0
    }

    pub fn is_valid(&self) -> bool {
        self.issues.is_empty() && !self.rows.is_empty()
    }

    pub fn to_payload(&self) -> Vec<Value> {
        self.rows
            .iter()
            .map(|row| {
                serde_json::json!({
                    "from_address": row.from_address,
                    "to_address": row.to_address,
                    "amount_eth": row.amount_eth,
                })
            })
            .collect()
    }
}

fn is_address(value: &str) -> bool {
    let normalized = value.trim().to_lowercase();
    normalized.len() == 42
        && normalized.starts_with("0x")
        && normalized[2..].chars().all(|c| c.is_ascii_hexdigit())
}

pub fn parse_csv(text: &str) -> CsvParse {
    let mut parsed = CsvParse::default();
    for (index, raw) in text.lines().enumerate() {
        let line_no = index + 1;
        let line = raw.trim();
        if line.is_empty() || line.starts_with('#') {
            continue;
        }
        let parts: Vec<&str> = line.split(',').map(str::trim).collect();
        // A header row is not data and is not an error.
        if parts
            .first()
            .map(|value| value.eq_ignore_ascii_case("from_address"))
            .unwrap_or(false)
        {
            continue;
        }
        parsed.data_lines += 1;

        if parts.len() < 3 {
            parsed.issues.push(CsvIssue {
                line: line_no,
                reason: "expected 3 columns: from_address, to_address, amount".to_string(),
                raw: line.to_string(),
            });
            continue;
        }
        let from = parts[0];
        let to = parts[1];
        let amount_raw = parts[2];
        if !is_address(from) {
            parsed.issues.push(CsvIssue {
                line: line_no,
                reason: format!("invalid sender address {from:?}"),
                raw: line.to_string(),
            });
            continue;
        }
        if !is_address(to) {
            parsed.issues.push(CsvIssue {
                line: line_no,
                reason: format!("invalid receiver address {to:?}"),
                raw: line.to_string(),
            });
            continue;
        }
        match amount_raw.parse::<f64>() {
            Ok(amount) if amount.is_finite() && amount > 0.0 => {
                parsed.rows.push(CsvRow {
                    line: line_no,
                    from_address: from.to_lowercase(),
                    to_address: to.to_lowercase(),
                    amount_eth: amount,
                });
            }
            _ => parsed.issues.push(CsvIssue {
                line: line_no,
                reason: format!("amount {amount_raw:?} is not a positive number"),
                raw: line.to_string(),
            }),
        }
    }
    parsed
}

#[cfg(test)]
mod tests {
    use super::*;

    const A: &str = "0x1111111111111111111111111111111111111111";
    const B: &str = "0x2222222222222222222222222222222222222222";

    #[test]
    fn header_and_comments_are_not_data() {
        let parsed = parse_csv(&format!(
            "# note\nfrom_address,to_address,amount\n{A},{B},1.5"
        ));
        assert_eq!(parsed.data_lines, 1);
        assert!(parsed.issues.is_empty());
        assert_eq!(parsed.rows.len(), 1);
        assert_eq!(parsed.rows[0].amount_eth, 1.5);
    }

    #[test]
    fn malformed_rows_are_reported_not_dropped() {
        let text = format!("{A},{B},1\nnot-an-address,{B},2\n{A},{B},zero\n{A},{B}");
        let parsed = parse_csv(&text);
        assert_eq!(parsed.rows.len(), 1);
        assert_eq!(parsed.data_lines, 4);
        assert_eq!(parsed.issues.len(), 3);
        assert_eq!(parsed.issues[0].line, 2);
        assert!(!parsed.is_valid());
    }

    #[test]
    fn short_addresses_are_rejected() {
        let parsed = parse_csv("0xabc,0xdef,1");
        assert!(parsed.rows.is_empty());
        // The row is reported once, with the first bad field that stopped it.
        assert_eq!(parsed.issues.len(), 1);
        assert!(parsed.issues[0].reason.contains("sender"));
    }

    #[test]
    fn empty_input_is_empty_not_invalid() {
        let parsed = parse_csv("\n\n# only a comment\n");
        assert!(parsed.is_empty());
        assert!(!parsed.is_valid());
    }
}
