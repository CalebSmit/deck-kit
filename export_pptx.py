"""Write a .pptx from a built deck: one PowerPoint slide per deck slide.

Each slide is the deck's own rendering, so it looks exactly like the HTML:
the first step is the picture, and each later step is a picture laid over it
that fades in on a click. The speaker notes are the slide's notes, step by
step. Slides cross-fade. The words are pictures, not text boxes, so the place
to edit is deck.json; rebuild and export again.

Standard library only: a .pptx is a zip of XML, and this writes the smallest
set of parts PowerPoint opens without offering to "repair" the file.
"""
from __future__ import annotations

import zipfile
from pathlib import Path
from xml.sax.saxutils import escape

EMU_W, EMU_H = 12192000, 6858000          # 13.333 x 7.5 in, 16:9
NS = ('xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" '
      'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" '
      'xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"')
R = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n'


def rels(items: list[tuple[str, str, str]]) -> str:
    body = "".join(f'<Relationship Id="{i}" Type="{R}/{t}" Target="{tg}"/>' for i, t, tg in items)
    return HEAD + f'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">{body}</Relationships>'


def esc(s: str) -> str:
    return escape(s, {'"': "&quot;"})


THEME = HEAD + f'''<a:theme {NS} name="deck"><a:themeElements>
<a:clrScheme name="deck"><a:dk1><a:srgbClr val="000000"/></a:dk1><a:lt1><a:srgbClr val="FFFFFF"/></a:lt1>
<a:dk2><a:srgbClr val="0B1220"/></a:dk2><a:lt2><a:srgbClr val="F2F2F2"/></a:lt2>
<a:accent1><a:srgbClr val="7CF2C9"/></a:accent1><a:accent2><a:srgbClr val="7AA7FF"/></a:accent2>
<a:accent3><a:srgbClr val="A5A5A5"/></a:accent3><a:accent4><a:srgbClr val="FFC000"/></a:accent4>
<a:accent5><a:srgbClr val="5B9BD5"/></a:accent5><a:accent6><a:srgbClr val="70AD47"/></a:accent6>
<a:hlink><a:srgbClr val="7AA7FF"/></a:hlink><a:folHlink><a:srgbClr val="954F72"/></a:folHlink></a:clrScheme>
<a:fontScheme name="deck"><a:majorFont><a:latin typeface="Calibri"/><a:ea typeface=""/><a:cs typeface=""/></a:majorFont>
<a:minorFont><a:latin typeface="Calibri"/><a:ea typeface=""/><a:cs typeface=""/></a:minorFont></a:fontScheme>
<a:fmtScheme name="deck"><a:fillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill>
<a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:fillStyleLst>
<a:lnStyleLst><a:ln w="6350"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln>
<a:ln w="12700"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln>
<a:ln w="19050"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln></a:lnStyleLst>
<a:effectStyleLst><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle>
<a:effectStyle><a:effectLst/></a:effectStyle></a:effectStyleLst>
<a:bgFillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill>
<a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>'''

CLRMAP = ('<p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" '
          'accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>')
GRP = ('<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>'
       '<p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>')
BLACK_BG = '<p:bg><p:bgPr><a:solidFill><a:srgbClr val="000000"/></a:solidFill><a:effectLst/></p:bgPr></p:bg>'

MASTER = HEAD + f'''<p:sldMaster {NS}><p:cSld>{BLACK_BG}<p:spTree>{GRP}</p:spTree></p:cSld>{CLRMAP}
<p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst></p:sldMaster>'''
LAYOUT = HEAD + f'''<p:sldLayout {NS} type="blank" preserve="1"><p:cSld name="Blank"><p:spTree>{GRP}</p:spTree></p:cSld>
<p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>'''


def ph_shape(id_: int, name: str, ph: str, x: int, y: int, w: int, h: int, body: str = "") -> str:
    kind = '<p:cNvSpPr><a:spLocks noGrp="1" noRot="1" noChangeAspect="1"/></p:cNvSpPr>' if ph == "sldImg" else '<p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr>'
    idx = ' idx="1"' if ph == "body" else ""
    empty = '<a:p><a:endParaRPr lang="en-US"/></a:p>'
    tx = f"<p:txBody><a:bodyPr/><a:lstStyle/>{body or empty}</p:txBody>" if ph == "body" else ""
    return (f'<p:sp><p:nvSpPr><p:cNvPr id="{id_}" name="{name}"/>{kind}<p:nvPr><p:ph type="{ph}"{idx}/></p:nvPr></p:nvSpPr>'
            f'<p:spPr><a:xfrm><a:off x="{x}" y="{y}"/><a:ext cx="{w}" cy="{h}"/></a:xfrm>'
            f'<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr>{tx}</p:sp>')


NOTES_W, NOTES_H = 6858000, 9144000
IMG_BOX = (685800, 457200, 5486400, 3086100)        # 16:9 thumbnail at the top of the notes page
BODY_BOX = (685800, 3886200, 5486400, 4800600)
NOTES_MASTER = HEAD + f'''<p:notesMaster {NS}><p:cSld><p:spTree>{GRP}
{ph_shape(2, "Slide Image", "sldImg", *IMG_BOX)}{ph_shape(3, "Notes", "body", *BODY_BOX)}</p:spTree></p:cSld>{CLRMAP}</p:notesMaster>'''


def run(text: str, bold: bool = False) -> str:
    b = ' b="1"' if bold else ""
    return f'<a:r><a:rPr lang="en-US" sz="1400"{b} dirty="0"/><a:t>{esc(text)}</a:t></a:r>'


def notes_slide(notes: list[str]) -> str:
    said = [n for n in notes if n]
    if len(notes) > 1 and len(set(said)) > 1:     # step by step, so the presenter knows what each click is for
        body = "".join(f"<a:p>{run('On arrival: ' if i == 0 else f'Click {i}: ', True)}{run(n)}</a:p>"
                       for i, n in enumerate(notes) if n)
    else:
        body = f"<a:p>{run(said[0])}</a:p>" if said else ""
    return HEAD + f'''<p:notes {NS}><p:cSld><p:spTree>{GRP}
{ph_shape(2, "Slide Image", "sldImg", *IMG_BOX)}{ph_shape(3, "Notes", "body", *BODY_BOX, body=body)}</p:spTree></p:cSld>
<p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:notes>'''


def pic(id_: int, rid: str, name: str, alt: str) -> str:
    return (f'<p:pic><p:nvPicPr><p:cNvPr id="{id_}" name="{esc(name)}" descr="{esc(alt)}"/>'
            f'<p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr><p:nvPr/></p:nvPicPr>'
            f'<p:blipFill><a:blip r:embed="{rid}"/><a:stretch><a:fillRect/></a:stretch></p:blipFill>'
            f'<p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="{EMU_W}" cy="{EMU_H}"/></a:xfrm>'
            f'<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>')


def timing(spids: list[int]) -> str:
    """One click per later step: its picture fades in over the one before."""
    if not spids:
        return ""
    n = [2]
    def nid():
        n[0] += 1
        return n[0]
    clicks = ""
    for sp in spids:
        a, b, c, d, e = nid(), nid(), nid(), nid(), nid()
        clicks += (f'<p:par><p:cTn id="{a}" fill="hold"><p:stCondLst><p:cond delay="indefinite"/></p:stCondLst><p:childTnLst>'
                   f'<p:par><p:cTn id="{b}" fill="hold"><p:stCondLst><p:cond delay="0"/></p:stCondLst><p:childTnLst>'
                   f'<p:par><p:cTn id="{c}" presetID="10" presetClass="entr" presetSubtype="0" fill="hold" grpId="0" nodeType="clickEffect">'
                   f'<p:stCondLst><p:cond delay="0"/></p:stCondLst><p:childTnLst>'
                   f'<p:set><p:cBhvr><p:cTn id="{d}" dur="1" fill="hold"><p:stCondLst><p:cond delay="0"/></p:stCondLst></p:cTn>'
                   f'<p:tgtEl><p:spTgt spid="{sp}"/></p:tgtEl><p:attrNameLst><p:attrName>style.visibility</p:attrName></p:attrNameLst></p:cBhvr>'
                   f'<p:to><p:strVal val="visible"/></p:to></p:set>'
                   f'<p:animEffect transition="in" filter="fade"><p:cBhvr><p:cTn id="{e}" dur="600"/>'
                   f'<p:tgtEl><p:spTgt spid="{sp}"/></p:tgtEl></p:cBhvr></p:animEffect>'
                   f'</p:childTnLst></p:cTn></p:par></p:childTnLst></p:cTn></p:par></p:childTnLst></p:cTn></p:par>')
    return ('<p:timing><p:tnLst><p:par><p:cTn id="1" dur="indefinite" restart="never" nodeType="tmRoot"><p:childTnLst>'
            '<p:seq concurrent="1" nextAc="seek"><p:cTn id="2" dur="indefinite" nodeType="mainSeq"><p:childTnLst>'
            + clicks +
            '</p:childTnLst></p:cTn><p:prevCondLst><p:cond evt="onPrev" delay="0"><p:tgtEl><p:sldTgt/></p:tgtEl></p:cond></p:prevCondLst>'
            '<p:nextCondLst><p:cond evt="onNext" delay="0"><p:tgtEl><p:sldTgt/></p:tgtEl></p:cond></p:nextCondLst></p:seq>'
            '</p:childTnLst></p:cTn></p:par></p:tnLst></p:timing>')


def slide_xml(images: list[str], title: str, fade: bool) -> str:
    pics = "".join(pic(2 + k, f"rId{2 + k}", f"Step {k + 1}", title) for k in range(len(images)))
    trans = '<p:transition spd="med"><p:fade/></p:transition>' if fade else ""
    return HEAD + f'''<p:sld {NS}><p:cSld>{BLACK_BG}<p:spTree>{GRP}{pics}</p:spTree></p:cSld>
<p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr>{trans}{timing([3 + k for k in range(len(images) - 1)])}</p:sld>'''


def write(out: Path, slides: list[dict], title: str = "Deck") -> Path:
    """slides: [{"images": [Path, ...] one per step, "notes": [str, ...], "title": str, "fade": bool}]"""
    n = len(slides)
    ct = ['<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>',
          '<Default Extension="xml" ContentType="application/xml"/>',
          '<Default Extension="jpeg" ContentType="image/jpeg"/>', '<Default Extension="png" ContentType="image/png"/>']
    pml = "application/vnd.openxmlformats-officedocument.presentationml"
    over = {"/ppt/presentation.xml": f"{pml}.presentation.main+xml",
            "/ppt/slideMasters/slideMaster1.xml": f"{pml}.slideMaster+xml",
            "/ppt/slideLayouts/slideLayout1.xml": f"{pml}.slideLayout+xml",
            "/ppt/notesMasters/notesMaster1.xml": f"{pml}.notesMaster+xml",
            "/ppt/theme/theme1.xml": "application/vnd.openxmlformats-officedocument.theme+xml",
            "/ppt/theme/theme2.xml": "application/vnd.openxmlformats-officedocument.theme+xml",
            "/ppt/presProps.xml": f"{pml}.presProps+xml", "/ppt/viewProps.xml": f"{pml}.viewProps+xml",
            "/ppt/tableStyles.xml": f"{pml}.tableStyles+xml",
            "/docProps/core.xml": "application/vnd.openxmlformats-package.core-properties+xml",
            "/docProps/app.xml": "application/vnd.openxmlformats-officedocument.extended-properties+xml"}
    for i in range(1, n + 1):
        over[f"/ppt/slides/slide{i}.xml"] = f"{pml}.slide+xml"
        over[f"/ppt/notesSlides/notesSlide{i}.xml"] = f"{pml}.notesSlide+xml"
    ct += [f'<Override PartName="{k}" ContentType="{v}"/>' for k, v in over.items()]

    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("[Content_Types].xml", HEAD + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
                   + "".join(ct) + "</Types>")
        pkg = "http://schemas.openxmlformats.org/package/2006/relationships"
        z.writestr("_rels/.rels", HEAD + f'<Relationships xmlns="{pkg}">'
                   f'<Relationship Id="rId1" Type="{R}/officeDocument" Target="ppt/presentation.xml"/>'
                   f'<Relationship Id="rId2" Type="{pkg}/metadata/core-properties" Target="docProps/core.xml"/>'
                   f'<Relationship Id="rId3" Type="{R}/extended-properties" Target="docProps/app.xml"/></Relationships>')
        z.writestr("docProps/core.xml", HEAD + '<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" '
                   'xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>' + esc(title) + '</dc:title></cp:coreProperties>')
        z.writestr("docProps/app.xml", HEAD + '<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties">'
                   f'<Application>deck-kit</Application><Slides>{n}</Slides></Properties>')
        sids = "".join(f'<p:sldId id="{256 + i}" r:id="rId{10 + i}"/>' for i in range(n))
        z.writestr("ppt/presentation.xml", HEAD + f'<p:presentation {NS} saveSubsetFonts="1">'
                   '<p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst>'
                   '<p:notesMasterIdLst><p:notesMasterId r:id="rId2"/></p:notesMasterIdLst>'
                   f'<p:sldIdLst>{sids}</p:sldIdLst><p:sldSz cx="{EMU_W}" cy="{EMU_H}"/>'
                   f'<p:notesSz cx="{NOTES_W}" cy="{NOTES_H}"/></p:presentation>')
        z.writestr("ppt/_rels/presentation.xml.rels", rels(
            [("rId1", "slideMaster", "slideMasters/slideMaster1.xml"), ("rId2", "notesMaster", "notesMasters/notesMaster1.xml"),
             ("rId3", "theme", "theme/theme1.xml"), ("rId4", "presProps", "presProps.xml"),
             ("rId5", "viewProps", "viewProps.xml"), ("rId6", "tableStyles", "tableStyles.xml")]
            + [(f"rId{10 + i}", "slide", f"slides/slide{i + 1}.xml") for i in range(n)]))
        z.writestr("ppt/presProps.xml", HEAD + f'<p:presentationPr {NS}/>')
        z.writestr("ppt/viewProps.xml", HEAD + f'<p:viewPr {NS}><p:normalViewPr><p:restoredLeft sz="15620"/>'
                   '<p:restoredTop sz="80000"/></p:normalViewPr><p:gridSpacing cx="76200" cy="76200"/></p:viewPr>')
        z.writestr("ppt/tableStyles.xml", HEAD + '<a:tblStyleLst xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" '
                   'def="{5C22544A-7EE6-4342-B048-85BDC9FD1C3A}"/>')
        z.writestr("ppt/theme/theme1.xml", THEME)
        z.writestr("ppt/theme/theme2.xml", THEME)
        z.writestr("ppt/slideMasters/slideMaster1.xml", MASTER)
        z.writestr("ppt/slideMasters/_rels/slideMaster1.xml.rels", rels(
            [("rId1", "slideLayout", "../slideLayouts/slideLayout1.xml"), ("rId2", "theme", "../theme/theme1.xml")]))
        z.writestr("ppt/slideLayouts/slideLayout1.xml", LAYOUT)
        z.writestr("ppt/slideLayouts/_rels/slideLayout1.xml.rels", rels([("rId1", "slideMaster", "../slideMasters/slideMaster1.xml")]))
        z.writestr("ppt/notesMasters/notesMaster1.xml", NOTES_MASTER)
        z.writestr("ppt/notesMasters/_rels/notesMaster1.xml.rels", rels([("rId1", "theme", "../theme/theme2.xml")]))
        m = 0
        for i, s in enumerate(slides, 1):
            items = [("rId1", "slideLayout", "../slideLayouts/slideLayout1.xml")]
            for k, img in enumerate(s["images"]):
                m += 1
                name = f"image{m}{img.suffix.lower().replace('.jpg', '.jpeg')}"
                z.write(img, f"ppt/media/{name}")
                items.append((f"rId{2 + k}", "image", f"../media/{name}"))
            items.append((f"rId{2 + len(s['images'])}", "notesSlide", f"../notesSlides/notesSlide{i}.xml"))
            z.writestr(f"ppt/slides/slide{i}.xml", slide_xml(s["images"], s["title"], s.get("fade", True)))
            z.writestr(f"ppt/slides/_rels/slide{i}.xml.rels", rels(items))
            z.writestr(f"ppt/notesSlides/notesSlide{i}.xml", notes_slide(s["notes"]))
            z.writestr(f"ppt/notesSlides/_rels/notesSlide{i}.xml.rels", rels(
                [("rId1", "notesMaster", "../notesMasters/notesMaster1.xml"), ("rId2", "slide", f"../slides/slide{i}.xml")]))
    return out
