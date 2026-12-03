use leptos::prelude::*;

use super::cx;

/// EMPTY — framed empty state inside a zone.
#[component]
pub fn Empty(
    message: String,
    #[prop(optional)] action: Option<Children>,
    #[prop(optional, into)] class: Option<String>,
) -> impl IntoView {
    view! {
        <div class=cx("flex flex-col items-center justify-center gap-3 py-10 text-center", class.as_deref())>
            <p class="max-w-sm text-[13px] leading-relaxed text-ghost">{message}</p>
            {match action {
                Some(action) => view! { <div>{action()}</div> }.into_any(),
                None => ().into_any(),
            }}
        </div>
    }
}
