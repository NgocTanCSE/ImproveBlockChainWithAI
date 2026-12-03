use leptos::prelude::*;

use super::cx;

/// HAZBAR — horizontal hazard fill for risk / progress / SLO burn.
#[component]
pub fn Hazbar(
    value: f64,
    #[prop(optional)] max: Option<f64>,
    #[prop(optional, into)] label: Option<String>,
    #[prop(optional, into)] class: Option<String>,
) -> impl IntoView {
    let max = max.unwrap_or(100.0);
    let pct = (value / max * 100.0).clamp(0.0, 100.0);
    let pct_text = format!("{:.0}%", pct);
    view! {
        <div class=cx("space-y-1", class.as_deref())>
            {match label {
                Some(label) => view! {
                    <div class="flex items-center justify-between">
                        <span class="font-mono text-[0.625rem] uppercase tracking-[0.06em] text-ghost">
                            {label}
                        </span>
                        <span class="font-mono text-[0.625rem] text-dim">{pct_text}</span>
                    </div>
                }
                .into_any(),
                None => ().into_any(),
            }}
            <div class="h-1 bg-hair overflow-hidden">
                <div class="h-full bg-hazard" style=format!("width: {pct}%")></div>
            </div>
        </div>
    }
}
