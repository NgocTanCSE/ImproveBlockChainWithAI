use leptos::prelude::*;

use super::cx;

/// Form label — small sans, dim phosphor.
#[component]
pub fn Label(
    #[prop(optional, into)] for_id: Option<String>,
    #[prop(optional, into)] class: Option<String>,
    children: Children,
) -> impl IntoView {
    view! {
        <label for=for_id class=cx(
            "text-sm font-medium text-dim leading-none peer-disabled:cursor-not-allowed peer-disabled:opacity-70",
            class.as_deref(),
        )>
            {children()}
        </label>
    }
}
