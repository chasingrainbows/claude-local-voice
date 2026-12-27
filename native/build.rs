fn main() {
    println!("cargo:rerun-if-changed=native/Info.plist");
    let root = env!("CARGO_MANIFEST_DIR");
    println!("cargo:rustc-link-arg=-Wl,-sectcreate,__TEXT,__info_plist,{root}/native/Info.plist");
}
