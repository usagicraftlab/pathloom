use reqwest::{multipart, Client, Url};
use serde_json::Value;
use std::collections::HashMap;
use std::time::Duration;

#[tauri::command]
pub async fn moonraker_post(
    address: String,
    port: u16,
    path: String,
    mut fields: HashMap<String, String>,
) -> Result<Value, String> {
    let mut url = Url::parse("http://localhost").unwrap();
    url.set_host(Some(&address)).map_err(|e| e.to_string())?;
    url.set_port(Some(port)).map_err(|_| "Invalid port")?;
    url.set_path(&path);
    let client = Client::builder()
        .connect_timeout(Duration::from_secs(5))
        .timeout(Duration::from_secs(120))
        .redirect(reqwest::redirect::Policy::none())
        .build()
        .map_err(|e| e.to_string())?;
    let post = client.post(url);
    let request = match path.as_str() {
        "/server/files/upload" => {
            let content = fields.remove("file").ok_or("Missing G-code")?;
            let filename = fields.remove("filename").ok_or("Missing filename")?;
            let part = multipart::Part::bytes(content.into_bytes()).file_name(filename);
            let mut form = multipart::Form::new();
            for (key, value) in fields {
                form = form.text(key, value);
            }
            post.multipart(form.part("file", part))
        }
        "/printer/gcode/script" | "/printer/print/start" => post.json(&fields),
        _ => return Err("Unknown Moonraker endpoint".into()),
    };
    let response = request.send().await.map_err(|e| {
        if e.is_connect() {
            format!("接続できませんでした ({e})")
        } else {
            e.to_string()
        }
    })?;
    let status = response.status();
    let body = response.text().await.map_err(|e| e.to_string())?;
    let json = serde_json::from_str::<Value>(&body);
    if !status.is_success() || json.as_ref().is_ok_and(|v| !v["error"].is_null()) {
        let reason = json
            .as_ref()
            .ok()
            .and_then(|v| v["error"]["message"].as_str())
            .unwrap_or(&body);
        return Err(format!(
            "HTTP {status} {}",
            reason.chars().take(400).collect::<String>()
        ));
    }
    let reply = json.map_err(|e| format!("Invalid Moonraker response: {e}"))?;
    if path != "/server/files/upload" && reply["result"] != "ok" {
        return Err("Moonraker did not acknowledge the command".into());
    }
    Ok(reply)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{
        io::{BufRead, BufReader, Read, Write},
        net::TcpListener,
        thread,
    };

    #[test]
    fn native_transport_encodes_upload_and_preserves_moonraker_errors() {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let port = listener.local_addr().unwrap().port();
        let server = thread::spawn(move || {
            for (endpoint, status, reply) in [
                (
                    "/server/files/upload",
                    "201 Created",
                    r#"{"item":{"path":"test.gcode"}}"#,
                ),
                (
                    "/printer/print/start",
                    "409 Conflict",
                    r#"{"error":{"message":"Printer busy"}}"#,
                ),
            ] {
                let (mut socket, _) = listener.accept().unwrap();
                let mut reader = BufReader::new(&socket);
                let mut headers = String::new();
                while !headers.ends_with("\r\n\r\n") {
                    assert!(reader.read_line(&mut headers).unwrap() > 0);
                }
                assert!(headers.starts_with(&format!("POST {endpoint} HTTP/1.1\r\n")));
                let length: usize = headers
                    .to_lowercase()
                    .lines()
                    .find_map(|h| h.strip_prefix("content-length: "))
                    .unwrap()
                    .parse()
                    .unwrap();
                let mut body = vec![0; length];
                reader.read_exact(&mut body).unwrap();
                let text = String::from_utf8(body).unwrap();
                if endpoint.ends_with("upload") {
                    assert!(headers.contains("multipart/form-data; boundary="));
                    for field in [
                        "name=\"root\"\r\n\r\ngcodes",
                        "name=\"print\"\r\n\r\nfalse",
                        "name=\"file\"; filename=\"test.gcode\"\r\n\r\nG1 X10",
                    ] {
                        assert!(text.contains(field), "{text}");
                    }
                } else {
                    assert_eq!(
                        serde_json::from_str::<Value>(&text).unwrap(),
                        serde_json::json!({"filename":"test.gcode"})
                    );
                }
                write!(
                    socket,
                    "HTTP/1.1 {status}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{reply}",
                    reply.len()
                )
                .unwrap();
            }
        });
        let runtime = tokio::runtime::Runtime::new().unwrap();
        let post = |path: &str, fields: &[(&str, &str)]| {
            runtime.block_on(moonraker_post(
                "127.0.0.1".into(),
                port,
                path.into(),
                fields
                    .iter()
                    .map(|&(k, v)| (k.to_owned(), v.to_owned()))
                    .collect(),
            ))
        };
        let uploaded = post(
            "/server/files/upload",
            &[
                ("root", "gcodes"),
                ("print", "false"),
                ("filename", "test.gcode"),
                ("file", "G1 X10"),
            ],
        )
        .unwrap();
        assert_eq!(uploaded["item"]["path"], "test.gcode");
        let error = post("/printer/print/start", &[("filename", "test.gcode")]).unwrap_err();
        assert!(error.contains("409") && error.contains("Printer busy"));
        server.join().unwrap();
    }
}
