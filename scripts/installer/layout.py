"""Write and check the Finder layout on the mounted HFS+ release image."""

import argparse
from pathlib import Path

from ds_store import DSStore
from mac_alias import Alias, Bookmark
from mac_alias.bookmark import kBookmarkPath

# Match the original 0.5.4 artwork in background.swift (points, not pixels).
WINDOW = {
    "WindowBounds": "{{180, 420}, {672, 442}}",
    "ShowStatusBar": False,
    "ShowToolbar": False,
    "ShowTabView": False,
    "ShowSidebar": False,
    "ContainerShowSidebar": False,
}
VIEW = {
    "viewOptionsVersion": 1,
    "backgroundType": 2,
    "backgroundColorRed": 1.0,
    "backgroundColorGreen": 1.0,
    "backgroundColorBlue": 1.0,
    "iconSize": 112.0,
    "textSize": 13.0,
    "arrangeBy": "none",
    "labelOnBottom": True,
    "showItemInfo": False,
    "showIconPreview": True,
    "gridOffsetX": 0.0,
    "gridOffsetY": 0.0,
    "gridSpacing": 100.0,
}
POSITIONS = {"OmniWave.app": (176, 224), "Applications": (496, 224)}
BACKGROUND = ".background/wave.tiff"


def write(volume):
    # Use the image's file IDs, not those of the staging directory. Don't
    # embed the build machine's temporary mount path into the alias.
    alias = Alias.for_file(str(volume / BACKGROUND))
    alias.volume.posix_path = None
    with DSStore.open(str(volume / ".DS_Store"), "w+") as store:
        root = store["."]
        root["bwsp"] = WINDOW
        root["icvp"] = dict(VIEW, backgroundImageAlias=alias.to_bytes())
        root["pBBk"] = Bookmark.for_file(str(volume / BACKGROUND))
        root["vSrn"] = ("long", 1)
        root["vstl"] = ("type", b"icnv")
        for name, point in POSITIONS.items():
            store[name]["Iloc"] = point


def verify(volume):
    with DSStore.open(str(volume / ".DS_Store"), "r") as store:
        root = store["."]
        for key, expected in (("bwsp", WINDOW), ("icvp", VIEW)):
            settings = root[key]
            for field, value in expected.items():
                if settings.get(field) != value:
                    raise ValueError(f"Finder layout mismatch: {key}.{field}")
        if root["vstl"][1] != b"icnv":
            raise ValueError("Expected Finder icon view")
        for name, point in POSITIONS.items():
            if store[name]["Iloc"] != point:
                raise ValueError(f"Wrong Finder position for {name}")
        alias = Alias.from_bytes(root["icvp"]["backgroundImageAlias"])
        if (
            alias.volume.name != "OmniWave"
            or alias.target.posix_path != "/" + BACKGROUND
            or alias.target.cnid != (volume / BACKGROUND).stat().st_ino
            or root["pBBk"].get(kBookmarkPath) != BACKGROUND.split("/")
        ):
            raise ValueError("Finder background does not point to the image artwork")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("mode", choices=["write", "verify"])
    parser.add_argument("volume", type=Path)
    args = parser.parse_args()
    mount = args.volume.resolve(strict=True)
    if not mount.is_mount() or not (mount / "OmniWave.app").is_dir():
        parser.error("Expected a mounted OmniWave disk image")
    if args.mode == "write":
        write(mount)
    try:
        verify(mount)
    except (KeyError, ValueError) as error:
        raise SystemExit(f"Invalid OmniWave DMG layout: {error}")
    print("Verified Finder window, background and drag targets")
