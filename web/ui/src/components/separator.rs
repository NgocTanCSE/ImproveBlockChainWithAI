use leptos::prelude::*;

use super::cx;

/// Mechanical separator — 1px `--frame` line, 0-radius.
/// `orientation`: "horizontal" (default) | "vertical"; `decorative`: maps to
/// `aria-hidden` when true.
#[component]
pub fn Separator(
    #[prop(optional, into)] class: Option<String>,
    #[prop(optional)] orientation: &'static str,
    #[prop(optional)] decorative: Option<bool>,
) -> impl IntoView {
    let orient_horizontal = orientation != "vertical";
    let classes = cx(
        if orient_horizontal {
            "shrink-0 bg-frame h-[1px] w-full"
        } else {
            "shrink-0 bg-frame h-full w-[1px]"
        },
        class.as_deref(),
    );
    view! {
        <div
            role="separator"
            attr:aria-orientation=if orient_horizontal { "horizontal" } else { "vertical" }
            attr:aria-hidden=if decorative.unwrap_or(true) { "true" } else { "false" }
            class=classes
        ></div>
    }
}
