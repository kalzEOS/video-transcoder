//! App stores and AppImage managers read the version from the metainfo file,
//! not from the app, so its newest entry must keep up.

#[test]
fn newest_metainfo_release_is_this_version() {
    let metainfo = include_str!("../../com.kalzi.videotranscoder.metainfo.xml");
    let newest = metainfo
        .split("<release version=\"")
        .nth(1)
        .and_then(|rest| rest.split('"').next());
    assert_eq!(
        newest,
        Some(env!("CARGO_PKG_VERSION")),
        "add a <release> entry at the top of com.kalzi.videotranscoder.metainfo.xml"
    );
}
