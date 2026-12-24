"""Export the Core guide's editable diagrams locally with draw.io Desktop."""
import argparse
import base64
import html
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile
from urllib.parse import unquote
import xml.etree.ElementTree as ET
from zipfile import ZipFile, ZIP_DEFLATED
import zlib


PAGES = ("overview", "components", "run", "stream", "view", "flow")
POSTERS = {"overview": 2, "components": 1.4, "flow": 2}
ROOT = Path(__file__).resolve().parent


def executable(path):
    if path:
        path = Path(path).expanduser()
        if path.is_dir():
            for pattern in ("draw.io.exe", "drawio", "draw.io-*-no-installer.exe"):
                found = sorted(path.glob(pattern))
                if found:
                    return found[-1].resolve()
        elif path.is_file():
            return path.resolve()
    else:
        for name in ("drawio", "draw.io", "drawio-desktop"):
            if command := shutil.which(name):
                return Path(command).resolve()
        for base in ("ProgramFiles", "LOCALAPPDATA"):
            if base in os.environ:
                for folder in ("draw.io", "Programs/draw.io"):
                    candidate = Path(os.environ[base]) / folder / "draw.io.exe"
                    if candidate.is_file():
                        return candidate
        mac = Path("/Applications/draw.io.app/Contents/MacOS/draw.io")
        if mac.is_file():
            return mac
    raise ValueError("Set --drawio to the draw.io Desktop executable or its folder.")


def read_map(path):
    doc = ET.parse(path)
    pages = doc.getroot().findall("diagram")
    if tuple(p.get("id") for p in pages) != PAGES:
        raise ValueError(f"{path}: expected the six original guide pages in order.")
    # Desktop saves may store deflated, URI-encoded XML inside each diagram.
    for page in pages:
        if page.find("mxGraphModel") is None:
            data = zlib.decompress(base64.b64decode(page.text or ""), -15)
            page.append(ET.fromstring(unquote(data.decode("utf-8"))))
            page.text = None
    doc.getroot().set("compressed", "false")
    return doc


def poster_copy(doc, out):
    """Remove PDF navigation only in the temporary PNG input."""
    root = doc.getroot()
    titles = {p.get("name") for p in root.findall("diagram")}
    for page in root.findall("diagram"):
        if page.get("id") not in POSTERS:
            root.remove(page)
            continue
        cells = page.find("mxGraphModel/root")
        for item in list(cells):
            value = item.get("value", "")
            text = html.unescape(re.sub("<[^>]+>", "", value)).strip()
            if item.get("link", "").startswith("data:page/") or text in titles:
                cells.remove(item)
            elif "draw.io" in value:
                item.set("value", value.replace(
                    "各组件的源码位置可在 draw.io 中悬停查看。", "每个节点标出源码名称与用途，内部实现和公开接口以图例区分。"
                ).replace(
                    "Hover over a component in draw.io to see its source location.",
                    "Markers distinguish public APIs, types and internal components."
                ))
        big = page.get("id") == "components"
        size, line, x, y, width, height = (25, 35, 2540, 36, 1000, 58) if big else (19, 27, 1240, 32, 625, 50)
        title = ET.SubElement(cells, "mxCell", id="export-title", vertex="1", parent="1",
            style="text;align=right;verticalAlign=middle;html=1;whiteSpace=wrap;fontFamily=Microsoft YaHei;spacing=0;fillColor=none;strokeColor=none;",
            value=f'<div style="font-size:{size}px;color:#50647B;line-height:{line}px;white-space:nowrap;"><b>chat-runtime-context    /    src/core</b></div>')
        ET.SubElement(title, "mxGeometry", x=str(x), y=str(y), width=str(width), height=str(height), **{"as": "geometry"})
    root.set("pages", str(len(POSTERS)))
    doc.write(out, encoding="utf-8", xml_declaration=True)


def render(app, source, output, *args):
    cmd = [str(app), "--export", "--format", output.suffix[1:], "--output", str(output),
           *args, str(source), "--user-data-dir=" + str(output.parent / "profile")]
    subprocess.run(cmd, cwd=output.parent, check=True, timeout=180)
    magic = b"%PDF-" if output.suffix == ".pdf" else b"\x89PNG\r\n\x1a\n"
    if output.is_file():
        with output.open("rb") as file:
            if file.read(len(magic)) == magic:
                return
    raise ValueError(f"draw.io did not produce {output.name}. Check the desktop executable.")


def pdf_with_links(source, template, output):
    """Replace rendered content while retaining the guide's bookmarks and zoom links."""
    from pypdf import PdfReader, PdfWriter
    from pypdf.generic import NameObject

    raw = PdfReader(str(source))
    book = PdfReader(str(template))
    if len(book.pages) != len(raw.pages) or len(raw.pages) != len(PAGES):
        raise ValueError("The handbook and drawing must each contain six pages.")
    for i, (old, new) in enumerate(zip(book.pages, raw.pages), 1):
        if any(abs(float(a) - float(b)) > 1 for a, b in zip(old.mediabox, new.mediabox)):
            raise ValueError(f"Page {i} changed size. Check page bounds before reusing navigation links.")
        # Edit the underlying page dictionary, then clone only reachable objects.
        page = old.indirect_reference.get_object()
        for key in ("/Contents", "/Resources"):
            page[NameObject(key)] = new.raw_get(key)
    writer = PdfWriter(clone_from=book)
    if raw.metadata and raw.metadata.get("/ModDate"):
        writer.add_metadata({"/ModDate": raw.metadata["/ModDate"]})
    writer.write(str(output))


def sync_index(doc, source, target):
    """Refresh the details and position of existing, named component cards."""
    model = doc.getroot().find("diagram[@id='components']/mxGraphModel")
    if (model.get("pageWidth"), model.get("pageHeight")) != ("3600", "2770"):
        raise ValueError("Update the map size in guide.js before syncing a resized page.")
    nodes = {node.get("id"): node for node in model.find("root")}
    cards = {}
    for obj in nodes.values():
        if not obj.get("sourceFile"):
            continue
        text = html.unescape(re.sub(r"<[^>]+>", " ", obj.get("label", ""))).split()
        if len(text) < 2 or text[0] in cards:
            raise ValueError(f"Missing or duplicate component name in {text!r}.")
        name = text[0]
        cell = obj.find("mxCell")
        box = cell.find("mxGeometry")
        if float(box.get("width", 0)) != 540:
            raise ValueError(f"{name}: guide.js expects component cards 540 units wide.")
        x = y = 0
        visited = set()
        while cell is not None:
            if cell in visited:
                raise ValueError(f"{name}: circular parent in diagram.")
            visited.add(cell)
            geo = cell.find("mxGeometry")
            if geo is not None:
                x += float(geo.get("x", 0))
                y += float(geo.get("y", 0))
            cell = nodes.get(cell.get("parent"))
            if cell is not None and cell.tag != "mxCell":
                cell = cell.find("mxCell")
        cards[name] = (" ".join(text[1:]), round(x), round(y), round(float(box.get("height"))))

    lines = source.read_text(encoding="utf-8").splitlines(keepends=True)
    for i, line in enumerate(lines):
        if not line.lstrip().startswith('["'):
            continue
        row = json.loads(line.strip().rstrip(","))
        if row[0] not in cards:
            raise ValueError(f"{row[0]} missing from the diagram. Update {source} for renamed or removed components.")
        row[1], row[4], row[5], row[6] = cards.pop(row[0])
        lines[i] = "    " + json.dumps(row, ensure_ascii=False) + ",\n"
    if cards:
        raise ValueError(f"Add {', '.join(cards)} to {source} first.")
    target.write_text("".join(lines), encoding="utf-8", newline="\n")


def package(site, out):
    # Include only published assets. Skip editor backups and local working files.
    files = [site / p for p in (".nojekyll", "index.html", "zh.html",
        "architecture/guide.css", "architecture/guide.js", "architecture/mark.svg",
        "architecture/example/runtime-demo.js", "architecture/example/THIRD-PARTY-LICENSES.txt",
        "en/architecture/text.js")]
    for arch in (site / "architecture", site / "en/architecture"):
        files += [arch / name for name in ("components.js", "core-architecture.drawio",
            "core-architecture.pdf", "example/CoreChatExample.tsx", "example/ProjectChatExample.tsx")]
        files += [arch / f"core-{key}.png" for key in POSTERS]
    with ZipFile(out, "w", ZIP_DEFLATED, compresslevel=9) as archive:
        for path in sorted(files):
            archive.write(path, "chat-runtime/" + path.relative_to(site).as_posix())


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--drawio", default=os.environ.get("DRAWIO_PATH"), help="draw.io executable or folder")
    parser.add_argument("--site", type=Path, default=ROOT / "site", help="site directory containing index.html")
    parser.add_argument("--lang", choices=("en", "zh", "both"), default="both")
    parser.add_argument("--pdf", action="store_true", help="also refresh the PDF with its original bookmarks (requires pypdf)")
    parser.add_argument("--sync-index", action="store_true", help="copy card descriptions and positions into components.js")
    parser.add_argument("--zip", action="store_true", help="repack the standard site alongside the site directory")
    args = parser.parse_args()
    app = executable(args.drawio)
    site = args.site.resolve()
    if args.pdf:
        import pypdf  # Check the optional dependency before starting the desktop renderer.
    # Stage both languages before replacing any existing picture.
    with tempfile.TemporaryDirectory(prefix="core-guide-") as tmp:
        work = Path(tmp).resolve()
        updates = {}
        for lang, folder in (("en", site / "en/architecture"), ("zh", site / "architecture")):
            if args.lang not in ("both", lang):
                continue
            print(f"Exporting {lang} from {folder}", flush=True)
            doc = read_map(folder / "core-architecture.drawio")
            if args.sync_index:
                catalog = folder / "components.js"
                updates[catalog] = work / f"{lang}-components.js"
                sync_index(doc, catalog, updates[catalog])
            if args.pdf:
                full = work / f"{lang}.drawio"
                doc.write(full, encoding="utf-8", xml_declaration=True)
                raw = work / f"{lang}-pages.pdf"
                render(app, full, raw, "--crop", "--all-pages")
                pdf = folder / "core-architecture.pdf"
                updates[pdf] = work / f"{lang}-guide.pdf"
                pdf_with_links(raw, pdf, updates[pdf])
            poster = work / f"{lang}-poster.drawio"
            poster_copy(doc, poster)
            for i, (name, scale) in enumerate(POSTERS.items()):
                target = folder / f"core-{name}.png"
                updates[target] = work / f"{lang}-{name}.png"
                render(app, poster, updates[target], "--page-index", str(i), "--scale", str(scale), "--border", "0")
        for dest, staged in updates.items():
            shutil.copyfile(staged, dest)
        if args.zip:
            bundle = work / "core-runtime-pages.zip"
            package(site, bundle)
            shutil.copyfile(bundle, site.parent / bundle.name)
        print(f"Updated {len(updates)} files in {site}")


if __name__ == "__main__":
    try:
        main()
    except ModuleNotFoundError as exc:
        sys.exit(f"{exc}. For --pdf install pypdf with: python -m pip install pypdf")
    except (ValueError, OSError, subprocess.SubprocessError, ET.ParseError, zlib.error) as exc:
        sys.exit(f"Export failed: {exc}")
