// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { makeZip } from "./zip-fixtures";
import { convertDocx, sanitizeDocumentHtml } from "./deliverable-docx";

const render = async (html: string): Promise<Document> =>
  new DOMParser().parseFromString(await sanitizeDocumentHtml(html), "text/html");

describe("sanitizeDocumentHtml : le HTML d'un .docx est assaini (#153)", () => {
  it("retire les scripts, gestionnaires on*, cadres, formulaires, styles et SVG", async () => {
    const dirty =
      '<p onclick="x()">a</p><script>alert(1)</script><img src="data:image/png;base64,iVBORw0KGgo=" onerror="x()" alt="ok">' +
      '<iframe src="https://evil.test"></iframe><form action="/x"><input></form><style>p{}</style>' +
      '<svg onload="x()"><circle/></svg><object data="x"></object><a href="javascript:alert(1)">lien</a>';
    const clean = await sanitizeDocumentHtml(dirty);
    expect(clean).not.toMatch(
      /<script|onclick|onerror|onload|<iframe|<form|<style|<svg|<object|javascript:/i,
    );
    expect(clean).toContain("<p>a</p>");
    expect(clean).toContain('alt="ok"');
  });

  it("garde la mise en forme d'un document : titres, listes, tableaux, gras", async () => {
    const doc = await render(
      "<h1>Titre</h1><p><strong>gras</strong> <em>it</em></p><ul><li>a</li></ul><table><tbody><tr><td colspan='2'>c</td></tr></tbody></table>",
    );
    expect(doc.querySelector("h1")?.textContent).toBe("Titre");
    expect(doc.querySelector("strong")?.textContent).toBe("gras");
    expect(doc.querySelectorAll("li")).toHaveLength(1);
    expect(doc.querySelector("td")?.getAttribute("colspan")).toBe("2");
  });

  it("liens : http(s) et mailto seulement, ouverts sans référent ni accès à la page", async () => {
    const doc = await render(
      '<a href="https://exemple.test/x">a</a><a href="mailto:a@b.test">b</a><a href="data:text/html,<b>">c</a><a href="vbscript:x">d</a>',
    );
    const links = [...doc.querySelectorAll("a")];
    expect(links[0]?.getAttribute("href")).toBe("https://exemple.test/x");
    expect(links[0]?.getAttribute("target")).toBe("_blank");
    expect(links[0]?.getAttribute("rel")).toBe("noopener noreferrer");
    expect(links[1]?.getAttribute("href")).toBe("mailto:a@b.test");
    expect(links[2]?.hasAttribute("href")).toBe(false);
    expect(links[3]?.hasAttribute("href")).toBe(false);
  });

  it("images : seulement des data: raster ; une image distante (pixel espion) est retirée", async () => {
    const doc = await render(
      '<img src="https://evil.test/p.png" alt="a"><img src="data:image/svg+xml;base64,PHN2Zz4=" alt="b">' +
        '<img src="data:image/png;base64,iVBORw0KGgo=" alt="c"><img src="/relative.png" alt="d">',
    );
    const images = [...doc.querySelectorAll("img")];
    expect(images.map((image) => image.getAttribute("alt"))).toEqual(["c"]);
  });
});

const DOCX = (documentXml: string, rels = "") =>
  makeZip([
    {
      name: "[Content_Types].xml",
      data: `<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`,
    },
    {
      name: "_rels/.rels",
      data: `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`,
    },
    {
      name: "word/_rels/document.xml.rels",
      data: `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${rels}</Relationships>`,
    },
    {
      name: "word/document.xml",
      data: `<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><w:body>${documentXml}</w:body></w:document>`,
    },
  ]);

describe("convertDocx : mammoth puis assainissement (#153)", () => {
  it("convertit un document Word en HTML", async () => {
    const result = await convertDocx(
      DOCX(
        '<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Bonjour</w:t></w:r></w:p><w:p><w:r><w:rPr><w:b/></w:rPr><w:t>gras</w:t></w:r></w:p>',
      ),
    );
    expect(result.ok).toBe(true);
    const html = result.ok ? result.value : "";
    expect(html).toContain("<h1>Bonjour</h1>");
    expect(html).toContain("<strong>gras</strong>");
  });

  it("un lien javascript: ou un gestionnaire injecté dans le texte ne survit pas", async () => {
    const result = await convertDocx(
      DOCX(
        '<w:p><w:hyperlink r:id="rId9"><w:r><w:t>piège</w:t></w:r></w:hyperlink><w:r><w:t>&lt;img src=x onerror=alert(1)&gt;&lt;script&gt;alert(2)&lt;/script&gt;</w:t></w:r></w:p>',
        '<Relationship Id="rId9" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="javascript:alert(1)" TargetMode="External"/>',
      ),
    );
    expect(result.ok).toBe(true);
    const html = result.ok ? result.value : "";
    // Le texte « <img onerror=…> » du document reste du texte : aucun élément n'est créé.
    const doc = new DOMParser().parseFromString(html, "text/html");
    expect(doc.querySelector("script, img, [onerror]")).toBeNull();
    expect(html).not.toMatch(/javascript:/i);
    expect(doc.body.textContent).toContain("piège");
  });

  it("pas un document : échec avec un message, sans lever", async () => {
    const result = await convertDocx(new TextEncoder().encode("ce n'est pas un docx"));
    expect(result).toEqual({
      ok: false,
      error: "Ce fichier n'est pas un document Word (.docx) valide.",
    });
  });

  it("archive piégée (taille décompressée démesurée) : refusée avant toute conversion", async () => {
    const zip = makeZip([{ name: "word/document.xml", data: "x", declaredSize: 4_000_000_000 }]);
    const result = await convertDocx(zip);
    expect(result.ok).toBe(false);
    expect(!result.ok && result.error).toContain("trop volumineux");
  });

  it("annuaire qui ment sur la taille décompressée : refusé avant mammoth", async () => {
    const zip = makeZip([
      {
        name: "word/document.xml",
        data: new Uint8Array(300 * 1024).fill(0x20),
        compress: true,
        declaredSize: 1024,
      },
    ]);
    const result = await convertDocx(zip, { maxEntryBytes: 256 * 1024, maxTotalBytes: 400 * 1024 });
    expect(result.ok).toBe(false);
    expect(!result.ok && result.error).toContain("trop volumineux");
  });
});
