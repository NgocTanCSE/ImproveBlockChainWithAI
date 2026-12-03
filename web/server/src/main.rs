//! Binary entry point; all logic lives in lib.rs so tests can import it.

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    let state = server::AppState::from_env();
    let port = std::env::var("PORT")
        .ok()
        .and_then(|value| value.parse::<u16>().ok())
        .unwrap_or(3001);
    let listener = tokio::net::TcpListener::bind(("0.0.0.0", port)).await?;
    eprintln!("server listening on 0.0.0.0:{port}");
    axum::serve(listener, server::app(state)).await?;
    Ok(())
}
