use leptos::prelude::*;

use super::cx;

/// READOUT — massive mono numeral. The macro-typography of telemetry.
#[component]
pub fn Readout(
    value: String,
    #[prop(optional, into)] unit: Option<String>,
    #[prop(optional)] tone: &'static str,
    #[prop(optional)] mono: Option<bool>,
    #[prop(optional, into)] class: Option<String>,
) -> impl IntoView {
    let tone = if tone.is_empty() { "default" } else { tone };
    let color = if tone == "hazard" {
        "text-hazard-text"
    } else if tone == "dim" {
        "text-dim"
    } else {
        "text-phosphor"
    };
    let font = if mono.unwrap_or(true) {
        "font-mono"
    } else {
        "font-sans font-black"
    };
    let unit_color = if tone == "hazard" {
        "text-hazard-muted"
    } else {
        "text-ghost"
    };
    view! {
        <div class=cx("flex items-baseline gap-1", class.as_deref())>
            <span class=format!(
                "readout {font} {color} leading-none",
            )>
                {value}
            </span>
            {match unit {
                Some(unit) => view! {
                    <span class=format!("text-[0.65rem] font-mono uppercase tracking-wider {unit_color}")>
                        {unit}
                    </span>
                }.into_any(),
                None => ().into_any(),
            }}
        </div>
    }
}
