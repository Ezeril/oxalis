// Copyright (c) 2026 Ezeril et Nexon
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0

use std::collections::{BTreeMap, HashMap};
use std::io;
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use serde::{Deserialize, Serialize};
use serde_json::{Map, Value, json};
use tauri::{State, Url};
use tokio::io::{AsyncRead, AsyncReadExt, AsyncWrite, AsyncWriteExt};
use tokio::net::windows::named_pipe::{NamedPipeServer, ServerOptions};
use tokio::sync::{Semaphore, watch};

use crate::journal::log_warning;

const PIPE: &str = r"\\.\pipe\discord-ipc-";
const PIPES: u32 = 10;
const MAX_APPS: usize = 32;
const MAX_FRAME: usize = 64 * 1024;
const NAME_TIMEOUT: Duration = Duration::from_secs(10);
const HELLO_TIMEOUT: Duration = Duration::from_secs(30);
const WAIT: Duration = Duration::from_secs(25);
const PAUSE: Duration = Duration::from_secs(1);

const HANDSHAKE: u32 = 0;
const FRAME: u32 = 1;
const CLOSE: u32 = 2;
const PING: u32 = 3;
const PONG: u32 = 4;

const INVALID_PAYLOAD: u32 = 4000;
const INVALID_COMMAND: u32 = 4002;
const INVALID_CLIENT: u32 = 4000;
const INVALID_VERSION: u32 = 4004;

const PLAYING: u64 = 0;
const TYPES: [u64; 4] = [PLAYING, 2, 3, 5];
const INSTANCE_FLAG: u64 = 1;
const SECONDS_LIMIT: u64 = 100_000_000_000;

#[derive(Debug, Clone, PartialEq, Serialize)]
struct Shared {
    socket: u32,
    pid: u32,
    activity: Value,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize)]
pub struct Published {
    version: u64,
    activities: BTreeMap<u32, Shared>,
}

struct Hub {
    published: watch::Sender<Published>,
    names: Mutex<HashMap<String, String>>,
    sockets: AtomicU32,
}

pub struct Activities(Arc<Hub>);

#[derive(Debug, PartialEq)]
struct App {
    id: String,
    name: String,
}

#[derive(Deserialize)]
struct Handshake {
    v: Value,
    client_id: String,
}

#[derive(Deserialize)]
struct Request {
    cmd: String,
    #[serde(default)]
    args: Value,
    #[serde(default)]
    evt: Value,
    #[serde(default)]
    nonce: Value,
}

impl Hub {
    fn new() -> Self {
        Self {
            published: watch::Sender::new(Published {
                version: 1,
                ..Published::default()
            }),
            names: Mutex::default(),
            sockets: AtomicU32::new(1),
        }
    }

    fn set(&self, socket: u32, shared: Option<Shared>) {
        self.published.send_if_modified(|published| {
            if published.activities.get(&socket) == shared.as_ref() {
                return false;
            }
            match shared {
                Some(shared) => published.activities.insert(socket, shared),
                None => published.activities.remove(&socket),
            };
            published.version += 1;
            true
        });
    }

    async fn after(&self, seen: u64) -> Published {
        let mut changes = self.published.subscribe();
        let wait = changes.wait_for(|published| published.version != seen);
        if let Ok(Ok(published)) = tokio::time::timeout(WAIT, wait).await {
            return published.clone();
        }
        self.published.borrow().clone()
    }

    async fn app(&self, id: &str) -> Option<App> {
        if !(17..=20).contains(&id.len()) || !id.bytes().all(|digit| digit.is_ascii_digit()) {
            return None;
        }
        let known = self.names.lock().ok()?.get(id).cloned();
        let name = match known {
            Some(name) => name,
            None => {
                let name = match app_name(id).await {
                    Ok(name) => name,
                    Err(error) => {
                        log_warning!("application partagée non reconnue : {error}");
                        return None;
                    }
                };
                self.names.lock().ok()?.insert(id.to_owned(), name.clone());
                name
            }
        };
        Some(App {
            id: id.to_owned(),
            name,
        })
    }
}

async fn app_name(id: &str) -> Result<String, String> {
    #[derive(Deserialize)]
    struct Public {
        name: String,
    }
    let failed = |error: reqwest::Error| error.without_url().to_string();
    let bytes = reqwest::Client::builder()
        .timeout(NAME_TIMEOUT)
        .https_only(true)
        .build()
        .map_err(failed)?
        .get(format!(
            "https://discord.com/api/v9/oauth2/applications/{id}/rpc"
        ))
        .send()
        .await
        .and_then(reqwest::Response::error_for_status)
        .map_err(failed)?
        .bytes()
        .await
        .map_err(failed)?;
    serde_json::from_slice::<Public>(&bytes)
        .map(|public| public.name)
        .map_err(crate::command_error)
}

async fn read_frame(pipe: &mut (impl AsyncRead + Unpin)) -> io::Result<(u32, Vec<u8>)> {
    let kind = pipe.read_u32_le().await?;
    let length = usize::try_from(pipe.read_u32_le().await?).unwrap_or(usize::MAX);
    if length > MAX_FRAME {
        return Err(io::Error::other("message trop long"));
    }
    let mut body = vec![0; length];
    pipe.read_exact(&mut body).await?;
    Ok((kind, body))
}

async fn write_frame(
    pipe: &mut (impl AsyncWrite + Unpin),
    kind: u32,
    body: &[u8],
) -> io::Result<()> {
    let length = u32::try_from(body.len()).map_err(io::Error::other)?;
    let mut frame = Vec::with_capacity(body.len() + 8);
    frame.extend_from_slice(&kind.to_le_bytes());
    frame.extend_from_slice(&length.to_le_bytes());
    frame.extend_from_slice(body);
    pipe.write_all(&frame).await?;
    pipe.flush().await
}

async fn send(pipe: &mut (impl AsyncWrite + Unpin), kind: u32, body: &Value) -> io::Result<()> {
    write_frame(pipe, kind, body.to_string().as_bytes()).await
}

fn ready() -> Value {
    json!({
        "cmd": "DISPATCH",
        "evt": "READY",
        "nonce": null,
        "data": {
            "v": 1,
            "config": {
                "cdn_host": "cdn.discordapp.com",
                "api_endpoint": "//discord.com/api",
                "environment": "production",
            },
            "user": {
                "id": "1",
                "username": "oxalis",
                "discriminator": "0",
                "global_name": "Oxalis",
                "avatar": null,
                "avatar_decoration_data": null,
                "bot": false,
                "flags": 0,
                "premium_type": 0,
            },
        },
    })
}

fn text(from: &Map<String, Value>, key: &str, min: usize, max: usize) -> Result<Value, String> {
    match from.get(key) {
        None | Some(Value::Null) => Ok(Value::Null),
        Some(Value::String(text)) if text.is_empty() => Ok(Value::Null),
        Some(Value::String(text)) if (min..=max).contains(&text.encode_utf16().count()) => {
            Ok(json!(text))
        }
        Some(_) => Err(format!("\"{key}\" must be {min} to {max} characters long")),
    }
}

fn link(from: &Map<String, Value>, key: &str, max: usize) -> Result<Value, String> {
    let value = text(from, key, 1, max)?;
    let valid = value.as_str().is_none_or(|text| {
        Url::parse(text).is_ok_and(|url| matches!(url.scheme(), "http" | "https"))
    });
    valid
        .then_some(value)
        .ok_or_else(|| format!("\"{key}\" must be a valid uri"))
}

fn number(value: &Value) -> Option<u64> {
    value.as_u64().or_else(|| {
        value
            .as_f64()
            .filter(|number| (0.0..9e15).contains(number))
            .map(|number| number as u64)
    })
}

fn section<'a>(
    from: &'a Map<String, Value>,
    key: &str,
) -> Result<Option<&'a Map<String, Value>>, String> {
    match from.get(key) {
        None | Some(Value::Null) => Ok(None),
        Some(Value::Object(section)) => Ok(Some(section)),
        Some(_) => Err(format!("\"{key}\" must be an object")),
    }
}

fn put(into: &mut Map<String, Value>, key: &str, value: Value) {
    if !value.is_null() {
        into.insert(key.to_owned(), value);
    }
}

fn timestamps(from: &Map<String, Value>) -> Result<Value, String> {
    let mut times = Map::new();
    for key in ["start", "end"] {
        let Some(value) = from.get(key).filter(|value| !value.is_null()) else {
            continue;
        };
        let time = number(value).ok_or_else(|| format!("\"{key}\" must be a number"))?;
        if time > 0 {
            let time = if time < SECONDS_LIMIT {
                time * 1000
            } else {
                time
            };
            times.insert(key.to_owned(), json!(time));
        }
    }
    Ok(if times.is_empty() {
        Value::Null
    } else {
        Value::Object(times)
    })
}

fn assets(from: &Map<String, Value>) -> Result<Value, String> {
    let mut assets = Map::new();
    for size in ["large", "small"] {
        let (image, label, url) = (
            format!("{size}_image"),
            format!("{size}_text"),
            format!("{size}_url"),
        );
        put(&mut assets, &image, text(from, &image, 1, 300)?);
        put(&mut assets, &label, text(from, &label, 2, 128)?);
        put(&mut assets, &url, link(from, &url, 256)?);
    }
    Ok(Value::Object(assets))
}

fn party(from: &Map<String, Value>) -> Result<Value, String> {
    let mut party = Map::new();
    put(&mut party, "id", text(from, "id", 2, 128)?);
    if let Some(size) = from.get("size").filter(|size| !size.is_null()) {
        let size: Option<Vec<u64>> = size
            .as_array()
            .filter(|size| size.len() == 2)
            .and_then(|size| size.iter().map(number).collect());
        let size = size.ok_or("\"size\" must contain 2 numbers")?;
        if size[0] > 0 && size[1] > 0 {
            party.insert("size".to_owned(), json!(size));
        }
    }
    Ok(Value::Object(party))
}

fn buttons(from: &Value) -> Result<(Vec<Value>, Vec<Value>), String> {
    let list = from
        .as_array()
        .filter(|list| (1..=2).contains(&list.len()))
        .ok_or("\"buttons\" must contain 1 to 2 items")?;
    list.iter()
        .map(|button| {
            let button = button.as_object().ok_or("a button must be an object")?;
            let (label, url) = (text(button, "label", 1, 32)?, link(button, "url", 512)?);
            if label.is_null() || url.is_null() {
                return Err("a button needs a label and an url".to_owned());
            }
            Ok((label, url))
        })
        .collect::<Result<Vec<_>, _>>()
        .map(|list| list.into_iter().unzip())
}

fn checked(from: &Map<String, Value>, app: &App) -> Result<Value, String> {
    let mut activity = Map::new();
    let name = text(from, "name", 1, 128)?;
    let kind = match from.get("type").filter(|kind| !kind.is_null()) {
        None => PLAYING,
        Some(kind) => number(kind)
            .filter(|kind| TYPES.contains(kind))
            .ok_or("\"type\" is not supported")?,
    };
    put(&mut activity, "application_id", json!(app.id));
    put(
        &mut activity,
        "name",
        if name.is_null() {
            json!(app.name)
        } else {
            name
        },
    );
    put(&mut activity, "type", json!(kind));
    put(&mut activity, "platform", json!("desktop"));
    for key in ["state", "details"] {
        put(&mut activity, key, text(from, key, 2, 128)?);
        let url = format!("{key}_url");
        put(&mut activity, &url, link(from, &url, 256)?);
    }
    if let Some(shown) = from
        .get("status_display_type")
        .filter(|shown| !shown.is_null())
    {
        let shown = number(shown)
            .filter(|shown| *shown <= 2)
            .ok_or("\"status_display_type\" is not supported")?;
        put(&mut activity, "status_display_type", json!(shown));
    }
    if let Some(times) = section(from, "timestamps")? {
        put(&mut activity, "timestamps", timestamps(times)?);
    }
    if let Some(images) = section(from, "assets")? {
        put(&mut activity, "assets", assets(images)?);
    }
    if let Some(group) = section(from, "party")? {
        put(&mut activity, "party", party(group)?);
    }
    let mut metadata = Map::new();
    if let Some(list) = from.get("buttons").filter(|list| !list.is_null()) {
        let (labels, urls) = buttons(list)?;
        put(&mut activity, "buttons", Value::Array(labels));
        metadata.insert("button_urls".to_owned(), Value::Array(urls));
    }
    put(&mut activity, "metadata", Value::Object(metadata));
    if from.get("instance").and_then(Value::as_bool) == Some(true) {
        put(&mut activity, "flags", json!(INSTANCE_FLAG));
    }
    Ok(Value::Object(activity))
}

fn set_activity(args: &Value, app: &App, socket: u32) -> Result<Option<Shared>, String> {
    let pid = args
        .get("pid")
        .and_then(number)
        .and_then(|pid| u32::try_from(pid).ok())
        .filter(|pid| *pid > 0)
        .ok_or("nonzero pid required")?;
    match args.get("activity") {
        None | Some(Value::Null) => Ok(None),
        Some(Value::Object(activity)) => Ok(Some(Shared {
            socket,
            pid,
            activity: checked(activity, app)?,
        })),
        Some(_) => Err("\"activity\" must be an object".to_owned()),
    }
}

fn answer(request: &Request, app: &App, hub: &Hub, socket: u32) -> Value {
    let refuse = |code: u32, message: &str| {
        json!({
            "cmd": request.cmd,
            "evt": "ERROR",
            "nonce": request.nonce,
            "data": { "code": code, "message": message },
        })
    };
    let data = match request.cmd.as_str() {
        "SET_ACTIVITY" => match set_activity(&request.args, app, socket) {
            Ok(shared) => {
                let data = shared
                    .as_ref()
                    .map_or(Value::Null, |shared| shared.activity.clone());
                hub.set(socket, shared);
                data
            }
            Err(message) => return refuse(INVALID_PAYLOAD, &message),
        },
        "SUBSCRIBE" | "UNSUBSCRIBE" => json!({ "evt": request.evt }),
        _ => return refuse(INVALID_COMMAND, "command not available"),
    };
    json!({ "cmd": request.cmd, "evt": null, "nonce": request.nonce, "data": data })
}

async fn greet(
    pipe: &mut (impl AsyncRead + AsyncWrite + Unpin),
    hub: &Hub,
) -> io::Result<Option<App>> {
    let (kind, body) = read_frame(pipe).await?;
    let hello = serde_json::from_slice::<Handshake>(&body).ok();
    let (code, message) = match hello {
        Some(hello) if kind == HANDSHAKE => {
            if hello.v != json!(1) && hello.v != json!("1") {
                (INVALID_VERSION, "Invalid Version")
            } else if let Some(app) = hub.app(&hello.client_id).await {
                send(pipe, FRAME, &ready()).await?;
                return Ok(Some(app));
            } else {
                (INVALID_CLIENT, "Invalid Client ID")
            }
        }
        _ => (INVALID_CLIENT, "Invalid Handshake"),
    };
    send(pipe, CLOSE, &json!({ "code": code, "message": message })).await?;
    Ok(None)
}

async fn listen(
    pipe: &mut (impl AsyncRead + AsyncWrite + Unpin),
    hub: &Hub,
    app: &App,
    socket: u32,
) -> io::Result<()> {
    loop {
        let (kind, body) = read_frame(pipe).await?;
        match kind {
            FRAME => match serde_json::from_slice::<Request>(&body) {
                Ok(request) => {
                    let reply = answer(&request, app, hub, socket);
                    send(pipe, FRAME, &reply).await?;
                }
                Err(_) => {
                    let reason = json!({ "code": INVALID_PAYLOAD, "message": "Invalid Payload" });
                    return send(pipe, CLOSE, &reason).await;
                }
            },
            PING => write_frame(pipe, PONG, &body).await?,
            PONG => {}
            _ => return Ok(()),
        }
    }
}

async fn serve(mut pipe: impl AsyncRead + AsyncWrite + Unpin, hub: &Hub) {
    let socket = hub.sockets.fetch_add(1, Ordering::Relaxed);
    let greeted = tokio::time::timeout(HELLO_TIMEOUT, greet(&mut pipe, hub)).await;
    if let Ok(Ok(Some(app))) = greeted {
        let ended = listen(&mut pipe, hub, &app, socket).await;
        hub.set(socket, None);
        if let Err(error) = ended
            && !matches!(
                error.kind(),
                io::ErrorKind::UnexpectedEof | io::ErrorKind::BrokenPipe
            )
        {
            log_warning!("activité partagée interrompue : {error}");
        }
    }
}

fn first_free() -> Option<(String, NamedPipeServer)> {
    (0..PIPES).find_map(|number| {
        let name = format!("{PIPE}{number}");
        let pipe = ServerOptions::new()
            .first_pipe_instance(true)
            .create(&name)
            .ok()?;
        Some((name, pipe))
    })
}

async fn run(hub: Arc<Hub>) {
    let Some((name, mut pipe)) = first_free() else {
        log_warning!("activités partagées indisponibles : aucun canal libre");
        return;
    };
    let places = Arc::new(Semaphore::new(MAX_APPS));
    loop {
        let Ok(place) = places.clone().acquire_owned().await else {
            return;
        };
        let connected = pipe.connect().await;
        let next = loop {
            match ServerOptions::new().create(&name) {
                Ok(next) => break next,
                Err(_) => tokio::time::sleep(PAUSE).await,
            }
        };
        let current = std::mem::replace(&mut pipe, next);
        if connected.is_ok() {
            let hub = hub.clone();
            tokio::spawn(async move {
                serve(current, &hub).await;
                drop(place);
            });
        }
    }
}

pub fn start(safe_mode: bool) -> Activities {
    let hub = Arc::new(Hub::new());
    if !safe_mode {
        tauri::async_runtime::spawn(run(hub.clone()));
    }
    Activities(hub)
}

#[tauri::command]
pub async fn shared_activities(
    seen: u64,
    activities: State<'_, Activities>,
) -> Result<Published, String> {
    Ok(activities.0.after(seen).await)
}

#[cfg(test)]
mod tests {
    use super::*;
    use tokio::io::DuplexStream;

    const ID: &str = "123456789012345678";

    fn app() -> App {
        App {
            id: ID.to_owned(),
            name: "Musique".to_owned(),
        }
    }

    fn check(activity: Value) -> Result<Value, String> {
        checked(activity.as_object().unwrap(), &app())
    }

    async fn ask(pipe: &mut DuplexStream, kind: u32, body: Value) -> (u32, Value) {
        send(pipe, kind, &body).await.unwrap();
        let (kind, body) = read_frame(pipe).await.unwrap();
        (kind, serde_json::from_slice(&body).unwrap())
    }

    #[test]
    fn an_activity_keeps_what_discord_shows() {
        let activity = check(json!({
            "type": 2,
            "details": "Titre",
            "state": "Artiste",
            "timestamps": { "start": 1_700_000_000, "end": 1_700_000_100_000u64 },
            "assets": { "large_image": "https://exemple.org/a.png", "large_text": "Album", "small_image": "" },
            "party": { "id": "groupe", "size": [1, 4] },
            "buttons": [{ "label": "Voir", "url": "https://exemple.org/" }],
            "secrets": { "join": "secret" },
            "instance": true,
            "inconnu": { "a": 1 }
        }))
        .unwrap();
        assert_eq!(
            activity,
            json!({
                "application_id": ID,
                "name": "Musique",
                "type": 2,
                "platform": "desktop",
                "details": "Titre",
                "state": "Artiste",
                "timestamps": { "start": 1_700_000_000_000u64, "end": 1_700_000_100_000u64 },
                "assets": { "large_image": "https://exemple.org/a.png", "large_text": "Album" },
                "party": { "id": "groupe", "size": [1, 4] },
                "buttons": ["Voir"],
                "metadata": { "button_urls": ["https://exemple.org/"] },
                "flags": 1
            })
        );
    }

    #[test]
    fn a_zero_start_is_dropped() {
        let activity = check(json!({ "timestamps": { "start": 0 }, "name": "Autre" })).unwrap();
        assert!(activity.get("timestamps").is_none());
        assert_eq!(activity["name"], "Autre");
        assert_eq!(activity["type"], 0);
    }

    #[test]
    fn invalid_activities_are_refused() {
        for activity in [
            json!({ "details": "x" }),
            json!({ "state": "a".repeat(129) }),
            json!({ "details": 3 }),
            json!({ "type": 4 }),
            json!({ "party": { "size": [1] } }),
            json!({ "timestamps": { "start": "hier" } }),
            json!({ "assets": [] }),
            json!({ "buttons": [] }),
            json!({ "buttons": [{ "label": "Voir", "url": "javascript:alert(1)" }] }),
            json!({ "details_url": "file:///c:/" }),
        ] {
            assert!(check(activity.clone()).is_err(), "{activity}");
        }
    }

    #[test]
    fn an_app_connects_shares_and_leaves() {
        tauri::async_runtime::block_on(async {
            let hub = Arc::new(Hub::new());
            hub.names
                .lock()
                .unwrap()
                .insert(ID.to_owned(), "Musique".to_owned());
            let (mut pipe, server) = tokio::io::duplex(4096);
            let served = tokio::spawn({
                let hub = hub.clone();
                async move { serve(server, &hub).await }
            });

            let (kind, hello) = ask(&mut pipe, HANDSHAKE, json!({ "v": 1, "client_id": ID })).await;
            assert_eq!((kind, &hello["evt"]), (FRAME, &json!("READY")));

            let args = json!({ "pid": 42, "activity": { "details": "Titre" } });
            let request = json!({ "cmd": "SET_ACTIVITY", "args": args, "nonce": "n1" });
            let (_, reply) = ask(&mut pipe, FRAME, request).await;
            assert_eq!(reply["nonce"], "n1");
            assert_eq!(reply["evt"], Value::Null);
            assert_eq!(reply["data"]["name"], "Musique");

            let published = hub.after(1).await;
            assert_eq!(published.version, 2);
            let shared = published.activities.values().next().unwrap();
            assert_eq!(
                (shared.pid, &shared.activity["details"]),
                (42, &json!("Titre"))
            );

            let (_, refused) = ask(
                &mut pipe,
                FRAME,
                json!({ "cmd": "SET_ACTIVITY", "args": { "pid": 0 }, "nonce": "n2" }),
            )
            .await;
            assert_eq!(
                (&refused["evt"], &refused["data"]["code"]),
                (&json!("ERROR"), &json!(4000))
            );

            let (_, refused) = ask(
                &mut pipe,
                FRAME,
                json!({ "cmd": "GET_GUILDS", "nonce": "n3" }),
            )
            .await;
            assert_eq!(refused["data"]["code"], 4002);

            assert_eq!(
                ask(&mut pipe, PING, json!({ "a": 1 })).await,
                (PONG, json!({ "a": 1 }))
            );

            drop(pipe);
            served.await.unwrap();
            let published = hub.after(2).await;
            assert!(published.activities.is_empty());
        });
    }

    #[test]
    fn unknown_apps_and_oversized_messages_are_refused() {
        tauri::async_runtime::block_on(async {
            for (hello, code) in [
                (json!({ "v": 1, "client_id": "../users" }), 4000),
                (json!({ "v": 2, "client_id": ID }), 4004),
                (json!({ "bonjour": true }), 4000),
            ] {
                let (mut pipe, server) = tokio::io::duplex(4096);
                let served = tokio::spawn(async move { serve(server, &Hub::new()).await });
                let (kind, reply) = ask(&mut pipe, HANDSHAKE, hello).await;
                assert_eq!((kind, &reply["code"]), (CLOSE, &json!(code)));
                served.await.unwrap();
            }
            let mut long = [FRAME.to_le_bytes(), u32::MAX.to_le_bytes()].concat();
            long.extend([0; 16]);
            assert!(read_frame(&mut long.as_slice()).await.is_err());
        });
    }
}
