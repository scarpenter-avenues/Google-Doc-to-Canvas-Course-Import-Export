/**
 * Google Apps Script: Google Doc -> Canvas Course Export (.imscc)
 *
 * How to use:
 * - Google Workspace Add-on (recommended for non-technical users): deploy as a
 *   Google Workspace Add-on for Google Docs (CardService UI).
 * - Script editor (manual): run `exportActiveDocToCanvasIMSCC()` from Apps Script.
 *
 * Doc format assumptions (based on `TestCanvasCoursefromGoogleDoc.html`):
 * - Modules are paragraphs styled as "Title" that DO NOT start with item metadata
 *   (i.e. the first metadata block does not contain a "Type:" line).
 * - Items are paragraphs styled as "Title" that DO start with item metadata
 *   (i.e. include a "Type: Assignment|Page|Header|External URL" line near the top).
 * - Each item starts with metadata lines (e.g., "Type: Assignment", "Due: 4/23/2026 9:00 AM")
 * - Metadata is used to configure the Canvas item and is excluded from the HTML content
 */

const CANVAS_IMSCC_CONFIG = {
  // Optional. These are informational fields that vary by Canvas instance/account.
  // Leaving them blank makes the export more portable across different Canvas accounts.
  // (Canvas will apply the destination account context on import.)
  canvasDomain: "",
  rootAccountId: "",
  rootAccountName: "",
  rootAccountUuid: "",

  // Used in `assignment_settings.xml`.
  // If blank, the script uses the Apps Script project's timezone.
  timeZone: "",
  // If blank, defaults to the resolved `timeZone` string.
  timeZoneEditedLabel: "",

  // Course settings defaults.
  defaultView: "modules",
  courseCode: "DOC",
  defaultDueTime: "09:00:00",

  assignmentGroupTitle: "Assignments",

  // Assignment defaults (override by adding metadata lines like "Grading type:", "Points:", etc.)
  defaultAssignmentWorkflowState: "published",
  defaultAssignmentGradingType: "not_graded", // e.g. "points", "pass_fail", "not_graded"
  defaultAssignmentSubmissionTypes: "not_graded", // e.g. "none", "online_upload", "not_graded"
  defaultAssignmentPointsPossible: "", // empty string means omit <points_possible>

  // Wiki page defaults.
  defaultWikiEditingRoles: "teachers",
  defaultWikiWorkflowState: "active",

  // Optional. Course navigation tab config is often account/tool-install specific.
  // Default to "no explicit tab config" to keep imports portable.
  tabConfigurationJson: "[]",

  // Copied from `test-uploader-export.imscc` (Canvas includes this text file).
  canvasExportTxt:
    "Q: What did the panda say when he was forced out of his natural habitat?\n" +
    "A: This is un-BEAR-able\n",
};

/**
 * Google Workspace Add-on entrypoint (CardService).
 * The function name must match the manifest's homepage trigger.
 */
function onHomepage(e) {
  return buildWorkspaceAddOnHomeCard_();
}

function buildWorkspaceAddOnHomeCard_() {
  const header = CardService.newCardHeader().setTitle("Doc to Canvas Course Export");

  const exportAction = CardService.newAction().setFunctionName("onWorkspaceAddOnExport_");
  const exportButton = CardService.newTextButton().setText("Export").setOnClickAction(exportAction);

  const section = CardService.newCardSection()
    .addWidget(
      CardService.newTextParagraph().setText(
        "Creates a Canvas course export file in Google Drive from this Doc’s tab structure."
      )
    )
    .addWidget(exportButton);

  return CardService.newCardBuilder().setHeader(header).addSection(section).build();
}

function onWorkspaceAddOnExport_(e) {
  try {
    const file = createCanvasExportFile_();
    const nav = CardService.newNavigation().pushCard(buildWorkspaceAddOnSuccessCard_(file));
    return CardService.newActionResponseBuilder()
      .setNotification(CardService.newNotification().setText("Export created"))
      .setNavigation(nav)
      .build();
  } catch (err) {
    const msg = (err && err.message) || String(err || "Unknown error");
    const nav = CardService.newNavigation().pushCard(buildWorkspaceAddOnErrorCard_(msg));
    return CardService.newActionResponseBuilder()
      .setNotification(CardService.newNotification().setText("Export failed"))
      .setNavigation(nav)
      .build();
  }
}

function buildWorkspaceAddOnSuccessCard_(file) {
  const header = CardService.newCardHeader().setTitle("Export created");

  const openLink = CardService.newOpenLink().setUrl(file.url).setOpenAs(CardService.OpenAs.FULL_SIZE);
  const openButton = CardService.newTextButton().setText("Open in Drive (download there)").setOpenLink(openLink);

  const deleteAction = CardService.newAction()
    .setFunctionName("onWorkspaceAddOnDeleteExport_")
    .setParameters({ fileId: file.id });
  const deleteButton = CardService.newTextButton().setText("Trash export").setOnClickAction(deleteAction);

  const backAction = CardService.newAction().setFunctionName("onWorkspaceAddOnBack_");
  const backButton = CardService.newTextButton().setText("Back").setOnClickAction(backAction);

  const section = CardService.newCardSection()
    .addWidget(CardService.newTextParagraph().setText("Created: " + file.name))
    .addWidget(openButton)
    .addWidget(
      CardService.newTextParagraph().setText(
        "Next steps:\n" +
          "1. In Drive, use the Download button in the top-left to download the file.\n" +
          "2. In Canvas, go to the <b>Settings</b> page and click Import Course Content.\n" +
          "3. Select Content Type: <b>Canvas Course Export Package</b>\n" +
          "4. Optionally select, you may choose to select specific content.\n" +
          "5. Click <b>+ Add to Import Queue</b>"
      )
    )
    .addWidget(
      CardService.newTextParagraph().setText(
        "After downloading, click “Trash export” to keep your Drive clean."
      )
    )
    .addWidget(deleteButton)
    .addWidget(backButton);

  return CardService.newCardBuilder().setHeader(header).addSection(section).build();
}

function buildWorkspaceAddOnErrorCard_(message) {
  const header = CardService.newCardHeader().setTitle("Export failed");

  const backAction = CardService.newAction().setFunctionName("onWorkspaceAddOnBack_");
  const backButton = CardService.newTextButton().setText("Back").setOnClickAction(backAction);

  const section = CardService.newCardSection()
    .addWidget(CardService.newTextParagraph().setText(String(message || "Unknown error")))
    .addWidget(backButton);

  return CardService.newCardBuilder().setHeader(header).addSection(section).build();
}

function onWorkspaceAddOnBack_(e) {
  return CardService.newActionResponseBuilder()
    .setNavigation(CardService.newNavigation().popCard())
    .build();
}

function onWorkspaceAddOnDeleteExport_(e) {
  const fileId = e && e.parameters ? String(e.parameters.fileId || "").trim() : "";
  if (!fileId) {
    return CardService.newActionResponseBuilder()
      .setNotification(CardService.newNotification().setText("Missing file id"))
      .build();
  }

  try {
    trashDriveFile_(fileId);
    return CardService.newActionResponseBuilder()
      .setNotification(CardService.newNotification().setText("Export moved to trash"))
      .setNavigation(CardService.newNavigation().popCard())
      .build();
  } catch (err) {
    const msg = (err && err.message) || String(err || "Unknown error");
    return CardService.newActionResponseBuilder()
      .setNotification(CardService.newNotification().setText("Failed to trash export: " + msg))
      .build();
  }
}

function driveViewUrlFromId_(fileId) {
  const id = encodeURIComponent(String(fileId || ""));
  return "https://drive.google.com/file/d/" + id + "/view";
}

function createDriveFileFromBlob_(blob) {
  const name = blob && blob.getName ? String(blob.getName() || "").trim() : "";
  const mimeType = blob && blob.getContentType ? String(blob.getContentType() || "").trim() : "";

  if (typeof Drive === "undefined" || !Drive.Files) {
    throw new Error(
      "Drive advanced service is not enabled. In Apps Script, go to Services and enable Drive API."
    );
  }

  // Prefer Drive API v3 (Drive.Files.create); fall back to v2 (Drive.Files.insert).
  /** @type {any} */
  let created;
  if (Drive.Files.create) {
    created = Drive.Files.create(
      { name: name || "canvas-export.imscc", mimeType: mimeType || "application/zip" },
      blob,
      { fields: "id,name,webViewLink" }
    );
    const id = String(created.id || "").trim();
    if (!id) throw new Error("Drive API did not return a file id.");
    const createdName = String(created.name || name || "canvas-export.imscc");
    const webViewLink = String(created.webViewLink || "").trim() || driveViewUrlFromId_(id);
    return { id: id, name: createdName, url: webViewLink };
  }

  if (Drive.Files.insert) {
    created = Drive.Files.insert(
      { title: name || "canvas-export.imscc", mimeType: mimeType || "application/zip" },
      blob
    );
    const id = String(created.id || "").trim();
    if (!id) throw new Error("Drive API did not return a file id.");
    const createdName = created.title || name || "canvas-export.imscc";
    return { id: id, name: String(createdName), url: driveViewUrlFromId_(id) };
  }

  throw new Error("Drive advanced service is missing Files.create/Files.insert.");
}

function trashDriveFile_(fileId) {
  const id = String(fileId || "").trim();
  if (!id) throw new Error("Missing file id.");

  if (typeof Drive === "undefined" || !Drive.Files) {
    throw new Error(
      "Drive advanced service is not enabled. In Apps Script, go to Services and enable Drive API."
    );
  }

  if (Drive.Files.update) {
    Drive.Files.update({ trashed: true }, id);
    return;
  }
  if (Drive.Files.trash) {
    Drive.Files.trash(id);
    return;
  }
  throw new Error("Drive advanced service is missing Files.update/Files.trash.");
}

function getEffectiveCanvasConfig_(baseConfig) {
  const resolvedTimeZone = resolveTimeZone_(baseConfig.timeZone);
  const resolvedTimeZoneEditedLabel = resolveTimeZoneEditedLabel_(
    baseConfig.timeZoneEditedLabel,
    resolvedTimeZone
  );

  return Object.assign({}, baseConfig, {
    timeZone: resolvedTimeZone,
    timeZoneEditedLabel: resolvedTimeZoneEditedLabel,
  });
}

function resolveTimeZone_(configuredTimeZone) {
  const tz = String(configuredTimeZone || "").trim();
  if (tz) return tz;

  try {
    if (typeof Session !== "undefined" && Session.getScriptTimeZone) {
      const scriptTz = String(Session.getScriptTimeZone() || "").trim();
      if (scriptTz) return scriptTz;
    }
  } catch (e) {
    // ignore
  }

  return "UTC";
}

function resolveTimeZoneEditedLabel_(configuredLabel, resolvedTimeZone) {
  const label = String(configuredLabel || "").trim();
  if (label) return label;
  return String(resolvedTimeZone || "UTC");
}

/**
 * Main entrypoint: parses the active Google Doc and creates a `.imscc` file in Drive.
 * @returns {string} The Drive file ID for the generated `.imscc`.
 */
function exportActiveDocToCanvasIMSCC() {
  const file = createCanvasExportFile_();
  Logger.log("Created IMSCC: %s", file.url);
  return file.id;
}

function createCanvasExportFile_() {
  const doc = DocumentApp.getActiveDocument();
  const docId = doc.getId();
  const courseTitle = doc.getName();

  const config = getEffectiveCanvasConfig_(CANVAS_IMSCC_CONFIG);
  const parseResult = parseActiveDocToCourse_(doc, config);
  const exportBlob = buildImsccBlob_(courseTitle, docId, parseResult, config);

  return createDriveFileFromBlob_(exportBlob);
}

/**
 * Debug helper: logs the inferred module/item outline without exporting.
 */
function previewActiveDocOutline() {
  const doc = DocumentApp.getActiveDocument();
  const config = getEffectiveCanvasConfig_(CANVAS_IMSCC_CONFIG);
  const parseResult = parseActiveDocToCourse_(doc, config);
  Logger.log(JSON.stringify(parseResult.outline, null, 2));
  return parseResult.outline;
}

/**
 * -----------------------------
 * Parsing (Doc -> Outline + HTML)
 * -----------------------------
 */

function parseActiveDocToCourse_(doc, config) {
  const imageCollector = createImageCollector_();
  const outline = [];

  const tabs = getAllTopLevelTabs_(doc);
  const hasTabHierarchy =
    tabs.length > 1 ||
    tabs.some(function (t) {
      try {
        return !!(t && t.getChildTabs && t.getChildTabs().length);
      } catch (e) {
        return false;
      }
    });

  if (hasTabHierarchy) {
    for (let i = 0; i < tabs.length; i++) {
      const tab = tabs[i];
      const moduleTitle = (tab.getTitle && tab.getTitle()) || ("Module " + (i + 1));

      const module = { title: moduleTitle, workflow_state: "active", items: [] };
      outline.push(module);

      const childTabs = tab.getChildTabs ? tab.getChildTabs() : [];
      if (childTabs && childTabs.length) {
        for (let j = 0; j < childTabs.length; j++) {
          const childTab = childTabs[j];
          const childTitle = (childTab.getTitle && childTab.getTitle()) || ("Item " + (j + 1));
          const docTab = childTab.asDocumentTab ? childTab.asDocumentTab() : null;
          if (!docTab || !docTab.getBody) continue;

          const itemParagraphs = getAllParagraphs_(docTab.getBody());
          const section = { title: childTitle, paragraphs: itemParagraphs };
          const parsedItem = parseItemSection_(section, config, imageCollector);
          module.items.push(parsedItem);
        }
      } else {
        // If a module tab has no child tabs, fall back to parsing its body for items.
        const moduleDocTab = tab.asDocumentTab ? tab.asDocumentTab() : null;
        if (!moduleDocTab || !moduleDocTab.getBody) continue;
        const moduleParagraphs = getAllParagraphs_(moduleDocTab.getBody());
        const parsedItems = parseBodyToItems_(moduleParagraphs, config, imageCollector);
        for (let k = 0; k < parsedItems.length; k++) module.items.push(parsedItems[k]);
      }
    }

    return { outline: outline, images: imageCollector.getImages() };
  }

  // Non-tabbed doc fallback: parse the active tab/body using headings/metadata.
  const body = doc.getBody();
  const paragraphs = getAllParagraphs_(body);
  const fallbackItems = parseBodyToModules_(paragraphs, config, imageCollector);
  for (let i = 0; i < fallbackItems.length; i++) outline.push(fallbackItems[i]);

  return { outline: outline, images: imageCollector.getImages() };
}

function getAllTopLevelTabs_(doc) {
  try {
    if (!doc || !doc.getTabs) return [];
    const tabs = doc.getTabs();
    return Array.isArray(tabs) ? tabs : [];
  } catch (e) {
    return [];
  }
}

function sectionStartsWithItemMetadata_(section) {
  let foundAnyMeta = false;

  for (let i = 0; i < section.paragraphs.length; i++) {
    const p = section.paragraphs[i];
    const text = (p.getText() || "").trim();
    if (!text) continue;

    const match = text.match(/^([^:]{1,40}):\s*(.*)$/);
    if (!match) break;

    foundAnyMeta = true;
    const key = String(match[1] || "")
      .trim()
      .toLowerCase();
    if (key === "type") return true;
  }

  // If we saw metadata but no Type:, treat it as a module title section (tab title).
  return false;
}

function splitIntoHeadingSections_(paragraphs) {
  /** @type {{title:string, paragraphs: GoogleAppsScript.Document.Paragraph[]}[]} */
  const sections = [];
  let current = null;

  for (let i = 0; i < paragraphs.length; i++) {
    const p = paragraphs[i];
    const heading = p.getHeading ? p.getHeading() : null;
    const isHeading = heading && heading !== DocumentApp.ParagraphHeading.NORMAL;
    if (isHeading) {
      if (current) sections.push(current);
      current = { title: (p.getText() || "").trim(), paragraphs: [] };
      continue;
    }
    if (!current) continue;
    current.paragraphs.push(p);
  }

  if (current) sections.push(current);
  return sections;
}

function parseBodyToItems_(paragraphs, config, imageCollector) {
  // Strategy:
  // 1) Prefer heading-delimited sections.
  // 2) If none exist, fall back to metadata-delimited blocks (Type: ...).
  const sections = splitIntoHeadingSections_(paragraphs);
  if (sections.length) {
    const items = [];
    for (let i = 0; i < sections.length; i++) {
      if (!sectionStartsWithItemMetadata_(sections[i])) continue;
      items.push(parseItemSection_(sections[i], config, imageCollector));
    }
    return items;
  }

  return splitIntoMetadataSections_(paragraphs).map(function (s) {
    return parseItemSection_(s, config, imageCollector);
  });
}

function parseBodyToModules_(paragraphs, config, imageCollector) {
  const sections = splitIntoHeadingSections_(paragraphs);
  if (!sections.length) {
    // Fallback: treat as a single module with items discovered by metadata blocks.
    const items = parseBodyToItems_(paragraphs, config, imageCollector);
    return items.length ? [{ title: "Module 1", workflow_state: "active", items: items }] : [];
  }

  const modules = [];
  /** @type {any|null} */
  let currentModule = null;

  for (let i = 0; i < sections.length; i++) {
    const section = sections[i];
    const title = (section.title || "").trim();
    if (!title) continue;

    if (!sectionStartsWithItemMetadata_(section)) {
      currentModule = { title: title, workflow_state: "active", items: [] };
      modules.push(currentModule);
      continue;
    }

    if (!currentModule) {
      currentModule = { title: "Module 1", workflow_state: "active", items: [] };
      modules.push(currentModule);
    }

    currentModule.items.push(parseItemSection_(section, config, imageCollector));
  }

  return modules;
}

function splitIntoMetadataSections_(paragraphs) {
  /** @type {{title:string, paragraphs: GoogleAppsScript.Document.Paragraph[]}[]} */
  const sections = [];

  let current = null;

  for (let i = 0; i < paragraphs.length; i++) {
    const p = paragraphs[i];
    const text = (p.getText() || "").trim();
    if (!text) {
      if (current) current.paragraphs.push(p);
      continue;
    }

    // Start a new item section when we hit the start of a metadata block.
    // Prefer "Title:" (common), fall back to "Type:" when Title isn't provided.
    const titleMatch = text.match(/^Title:\s*(.*)$/i);
    const typeMatch = text.match(/^Type:\s*(.*)$/i);
    if (titleMatch) {
      if (current) sections.push(current);
      current = { title: String(titleMatch[1] || "").trim(), paragraphs: [p] };
      continue;
    }
    if (typeMatch && !current) {
      current = { title: "", paragraphs: [p] };
      continue;
    }

    if (current) current.paragraphs.push(p);
  }

  if (current) sections.push(current);

  // Filter out sections that don't have a Type: line.
  return sections.filter(function (sec) {
    return sectionStartsWithItemMetadata_(sec);
  });
}

function parseItemSection_(section, config, imageCollector) {
  const meta = {};
  const contentParagraphs = [];

  const metaKeys = {
    title: "title",
    type: "type",
    due: "due",
    url: "url",
    "open in new tab": "open_in_new_tab",
    "grading type": "grading_type",
    points: "points",
    "submission types": "submission_types",
    "workflow state": "workflow_state",
  };

  let foundMeta = false;
  let inMeta = true;

  for (let i = 0; i < section.paragraphs.length; i++) {
    const p = section.paragraphs[i];
    const text = (p.getText() || "").trim();

    if (inMeta) {
      if (!text) {
        // Always ignore blank lines while parsing metadata.
        continue;
      }

      const match = text.match(/^([^:]{1,40}):\s*(.*)$/);
      if (match) {
        const rawKey = match[1].trim().toLowerCase();
        const value = (match[2] || "").trim();
        if (Object.prototype.hasOwnProperty.call(metaKeys, rawKey)) {
          meta[metaKeys[rawKey]] = value;
          foundMeta = true;
          continue;
        }
      }

      // First non-metadata line after we've seen metadata => content begins.
      if (foundMeta) inMeta = false;
      // If we haven't found any metadata yet, treat this as content anyway.
      if (!foundMeta) inMeta = false;
    }

    contentParagraphs.push(p);
  }

  const itemTitle = (meta.title || section.title || "").trim();
  const normalizedType = normalizeItemType_(meta.type || "");

  const htmlContent =
    normalizedType === "assignment" || normalizedType === "page"
      ? paragraphsToCanvasHtml_(contentParagraphs, config, imageCollector)
      : "";

  return {
    title: itemTitle,
    type: normalizedType,
    meta: meta,
    html: htmlContent,
  };
}

function normalizeItemType_(typeString) {
  const s = String(typeString || "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");

  if (s === "assignment") return "assignment";
  if (s === "page") return "page";
  if (s === "header") return "header";
  if (s === "external url" || s === "externalurl" || s === "external link" || s === "link") return "external_url";
  return "unknown";
}

function paragraphsToCanvasHtml_(paragraphs, config, imageCollector) {
  const parts = [];
  for (let i = 0; i < paragraphs.length; i++) {
    const html = paragraphToCanvasHtml_(paragraphs[i], config, imageCollector);
    if (html) parts.push(html);
  }
  return parts.join("\n");
}

function paragraphToCanvasHtml_(paragraph, config, imageCollector) {
  const pieces = [];

  const numChildren = paragraph.getNumChildren();
  for (let i = 0; i < numChildren; i++) {
    const child = paragraph.getChild(i);
    const t = child.getType();
    if (t === DocumentApp.ElementType.TEXT) {
      pieces.push(textElementToHtml_(child.asText()));
    } else if (t === DocumentApp.ElementType.INLINE_IMAGE) {
      const imageInfo = imageCollector.addInlineImage(child.asInlineImage());
      const encodedFileName = encodeURIComponent(imageInfo.fileName).replace(/%2F/g, "/");
      const src = "$IMS-CC-FILEBASE$/Uploaded%20Media/" + encodedFileName;
      pieces.push(
        '<img src="' + src + '" alt="' + escapeHtml_(imageInfo.fileName) + '" loading="lazy">'
      );
    } else if (t === DocumentApp.ElementType.HORIZONTAL_RULE) {
      pieces.push("<hr />");
    } else if (child.getText) {
      pieces.push(escapeHtml_(child.getText()));
    }
  }

  const inner = pieces.join("");
  const textOnly = inner.replace(/<[^>]+>/g, "").trim();
  if (!textOnly && inner.indexOf("<img") === -1 && inner.indexOf("<hr") === -1) return "";
  return "<p>" + inner + "</p>";
}

function textElementToHtml_(text) {
  const fullText = text.getText() || "";
  if (!fullText) return "";

  const indices = text.getTextAttributeIndices();
  const result = [];

  for (let i = 0; i < indices.length; i++) {
    const start = indices[i];
    const end = i + 1 < indices.length ? indices[i + 1] : fullText.length;
    const segmentText = fullText.substring(start, end);
    if (!segmentText) continue;

    const attrs = text.getAttributes(start);
    const linkUrl = attrs[DocumentApp.Attribute.LINK_URL] || "";
    const isBold = !!attrs[DocumentApp.Attribute.BOLD];
    const isItalic = !!attrs[DocumentApp.Attribute.ITALIC];
    const isUnderline = !!attrs[DocumentApp.Attribute.UNDERLINE];
    const color = attrs[DocumentApp.Attribute.FOREGROUND_COLOR] || "";

    let out = escapeHtml_(segmentText);

    if (isBold) out = "<strong>" + out + "</strong>";
    if (isItalic) out = "<em>" + out + "</em>";

    const spanStyles = [];
    if (isUnderline) spanStyles.push("text-decoration: underline");
    if (color && typeof color === "string" && color.trim() && color !== "#000000") {
      spanStyles.push("color: " + color.trim());
    }
    if (spanStyles.length) out = '<span style="' + spanStyles.join("; ") + '">' + out + "</span>";

    if (linkUrl) {
      const target = /^https?:\/\//i.test(linkUrl) ? ' target="_blank"' : "";
      out =
        '<a class="inline_disabled external" href="' +
        escapeHtmlAttribute_(linkUrl) +
        '"' +
        target +
        ">" +
        out +
        "</a>";
    }

    result.push(out);
  }

  return result.join("");
}

/**
 * -----------------------------
 * IMSCC build (Outline -> Zip)
 * -----------------------------
 */

function buildImsccBlob_(courseTitle, docId, parseResult, config) {
  const createdDate = Utilities.formatDate(new Date(), "UTC", "yyyy-MM-dd");
  const manifestId = makeGid_("manifest:" + docId + ":" + createdDate);
  const courseSettingsId = makeGid_("course_settings:" + docId);
  const assignmentGroupTitle = config.assignmentGroupTitle || "Assignments";
  const assignmentGroupId = makeGid_("assignment_group:" + assignmentGroupTitle);

  const idContext = createIdContext_();
  const slugger = createSlugger_();

  // Build structured objects with stable identifiers.
  const modules = [];
  const pages = [];
  const assignments = [];
  const webLinks = [];

  for (let moduleIndex = 0; moduleIndex < parseResult.outline.length; moduleIndex++) {
    const mod = parseResult.outline[moduleIndex];
    const moduleId = makeGid_("module:" + mod.title);
    const moduleObj = {
      identifier: moduleId,
      title: mod.title,
      workflow_state: mod.workflow_state || "active",
      position: moduleIndex + 1,
      items: [],
    };

    for (let itemIndex = 0; itemIndex < (mod.items || []).length; itemIndex++) {
      const item = mod.items[itemIndex];
      const itemId = makeGid_(
        "module_item:" + moduleObj.identifier + ":" + itemIndex + ":" + (item.title || "")
      );

      const itemType = item.type;
      if (itemType === "assignment") {
        const assignmentId = makeGid_("assignment:" + moduleObj.identifier + ":" + (item.title || ""));
        const fileSlug = slugger.slug(item.title || "assignment");
        const fileName = fileSlug + ".html";

        const dueInfo = parseDueMetadata_(item.meta && item.meta.due, config.timeZone);
        const gradingType = (item.meta && item.meta.grading_type) || config.defaultAssignmentGradingType;
        const submissionTypes =
          (item.meta && item.meta.submission_types) || config.defaultAssignmentSubmissionTypes;
        const pointsPossible = (item.meta && item.meta.points) || config.defaultAssignmentPointsPossible;

        assignments.push({
          identifier: assignmentId,
          title: item.title,
          fileName: fileName,
          html: wrapAssignmentHtml_(item.title, item.html),
          settingsXml: buildAssignmentSettingsXml_({
            identifier: assignmentId,
            title: item.title,
            dueInfo: dueInfo,
            workflowState:
              (item.meta && item.meta.workflow_state) || config.defaultAssignmentWorkflowState || "published",
            assignmentGroupId: assignmentGroupId,
            position: assignments.length + 1,
            timeZoneEditedLabel: config.timeZoneEditedLabel,
            gradingType: gradingType,
            submissionTypes: submissionTypes,
            pointsPossible: pointsPossible,
          }),
        });

        moduleObj.items.push({
          identifier: itemId,
          content_type: "Assignment",
          title: item.title,
          identifierref: assignmentId,
          position: itemIndex + 1,
          new_tab: null,
          indent: 0,
          workflow_state: "active",
        });
      } else if (itemType === "page") {
        const pageId = makeGid_("page:" + moduleObj.identifier + ":" + (item.title || ""));
        const fileSlug = slugger.slug(item.title || "page");
        const fileName = fileSlug + ".html";

        pages.push({
          identifier: pageId,
          title: item.title,
          fileName: fileName,
          html: wrapWikiPageHtml_(item.title, pageId, config, item.html),
        });

        moduleObj.items.push({
          identifier: itemId,
          content_type: "WikiPage",
          title: item.title,
          identifierref: pageId,
          position: itemIndex + 1,
          new_tab: null,
          indent: 0,
          workflow_state: "active",
        });
      } else if (itemType === "external_url") {
        const url = (item.meta && item.meta.url) || "";
        const newTab = String((item.meta && item.meta.open_in_new_tab) || "")
          .trim()
          .toLowerCase();
        const openInNewTab = newTab === "true" || newTab === "yes" || newTab === "1";
        const webLinkId = makeGid_("weblink:" + moduleObj.identifier + ":" + (item.title || "") + ":" + url);

        webLinks.push({
          identifier: webLinkId,
          title: item.title,
          url: url,
          xml: buildWebLinkXml_(item.title, url),
        });

        moduleObj.items.push({
          identifier: itemId,
          content_type: "ExternalUrl",
          title: item.title,
          identifierref: itemId, // Canvas module_meta uses the item identifier here (not the weblink resource id).
          url: url,
          new_tab: openInNewTab ? "true" : null,
          indent: 0,
          position: itemIndex + 1,
          workflow_state: "active",
        });

        // Add mapping for manifest organization: module item identifier -> weblink resource id
        idContext.setOrgIdentifierRef(itemId, webLinkId);
      } else if (itemType === "header") {
        moduleObj.items.push({
          identifier: itemId,
          content_type: "ContextModuleSubHeader",
          title: item.title,
          position: itemIndex + 1,
          indent: 0,
          workflow_state: "active",
        });
      } else {
        // Unknown type: preserve as header so it still appears in the module.
        moduleObj.items.push({
          identifier: itemId,
          content_type: "ContextModuleSubHeader",
          title: item.title || "Untitled",
          position: itemIndex + 1,
          indent: 0,
          workflow_state: "active",
        });
      }
    }

    modules.push(moduleObj);
  }

  const courseSettingsXml = buildCourseSettingsXml_({
    identifier: courseSettingsId,
    title: courseTitle,
    courseCode: config.courseCode || "DOC",
    tabConfigurationJson: config.tabConfigurationJson,
    defaultView: config.defaultView || "modules",
    defaultDueTime: config.defaultDueTime || "09:00:00",
    rootAccountUuid: config.rootAccountUuid || "",
  });

  const moduleMetaXml = buildModuleMetaXml_(modules);
  const assignmentGroupsXml = buildAssignmentGroupsXml_(assignmentGroupId, assignmentGroupTitle);
  const filesMetaXml = buildFilesMetaXml_(parseResult.images);
  const contextXml = buildContextXml_({
    courseId: "0",
    courseName: courseTitle,
    rootAccountId: config.rootAccountId || "",
    rootAccountName: config.rootAccountName || "",
    rootAccountUuid: config.rootAccountUuid || "",
    canvasDomain: config.canvasDomain || "",
  });
  const mediaTracksXml = buildMediaTracksXml_();
  const canvasExportTxt = config.canvasExportTxt || "";

  const imsmanifestXml = buildImsManifestXml_({
    manifestId: manifestId,
    courseTitle: courseTitle,
    createdDate: createdDate,
    courseSettingsId: courseSettingsId,
    modules: modules,
    pages: pages,
    assignments: assignments,
    webLinks: webLinks,
    images: parseResult.images,
    orgIdentifierRefOverrides: idContext.orgIdentifierRefOverrides,
  });

  /** @type {GoogleAppsScript.Base.Blob[]} */
  const blobs = [];
  blobs.push(Utilities.newBlob(imsmanifestXml, "text/xml", "imsmanifest.xml"));

  // course_settings/*
  blobs.push(Utilities.newBlob(courseSettingsXml, "text/xml", "course_settings/course_settings.xml"));
  blobs.push(Utilities.newBlob(moduleMetaXml, "text/xml", "course_settings/module_meta.xml"));
  blobs.push(Utilities.newBlob(assignmentGroupsXml, "text/xml", "course_settings/assignment_groups.xml"));
  blobs.push(Utilities.newBlob(filesMetaXml, "text/xml", "course_settings/files_meta.xml"));
  blobs.push(Utilities.newBlob(contextXml, "text/xml", "course_settings/context.xml"));
  blobs.push(Utilities.newBlob(mediaTracksXml, "text/xml", "course_settings/media_tracks.xml"));
  blobs.push(Utilities.newBlob(canvasExportTxt, "text/plain", "course_settings/canvas_export.txt"));

  // wiki_content/*
  for (let i = 0; i < pages.length; i++) {
    const p = pages[i];
    blobs.push(Utilities.newBlob(p.html, "text/html", "wiki_content/" + p.fileName));
  }

  // assignments: <id>/*
  for (let i = 0; i < assignments.length; i++) {
    const a = assignments[i];
    blobs.push(Utilities.newBlob(a.html, "text/html", a.identifier + "/" + a.fileName));
    blobs.push(Utilities.newBlob(a.settingsXml, "text/xml", a.identifier + "/assignment_settings.xml"));
  }

  // External URLs: <weblinkId>.xml
  for (let i = 0; i < webLinks.length; i++) {
    const wl = webLinks[i];
    blobs.push(Utilities.newBlob(wl.xml, "text/xml", wl.identifier + ".xml"));
  }

  // Media (images)
  for (let i = 0; i < parseResult.images.length; i++) {
    const img = parseResult.images[i];
    // Ensure the blob has the correct zip path name.
    blobs.push(img.blob.copyBlob().setName(img.path));
  }

  const exportName = slugify_(courseTitle || "canvas-course") + "-export.imscc";
  const zip = Utilities.zip(blobs, exportName);
  zip.setContentType("application/zip");
  return zip;
}

function wrapAssignmentHtml_(title, contentHtml) {
  return (
    '<html>\n<head>\n<meta http-equiv="Content-Type" content="text/html; charset=utf-8"/>\n' +
    "<title>Assignment: " +
    escapeHtml_(title) +
    "</title>\n</head>\n<body>\n" +
    (contentHtml || "") +
    "\n</body>\n</html>\n"
  );
}

function wrapWikiPageHtml_(title, identifier, config, contentHtml) {
  return (
    '<html>\n<head>\n<meta http-equiv="Content-Type" content="text/html; charset=utf-8"/>\n' +
    "<title>" +
    escapeHtml_(title) +
    "</title>\n" +
    '<meta name="identifier" content="' +
    escapeHtmlAttribute_(identifier) +
    '"/>\n' +
    '<meta name="editing_roles" content="' +
    escapeHtmlAttribute_(config.defaultWikiEditingRoles || "teachers") +
    '"/>\n' +
    '<meta name="workflow_state" content="' +
    escapeHtmlAttribute_(config.defaultWikiWorkflowState || "active") +
    '"/>\n' +
    "</head>\n<body>\n" +
    (contentHtml || "") +
    "\n</body>\n</html>\n"
  );
}

/**
 * -----------------------------
 * XML builders (templates)
 * -----------------------------
 */

function buildImsManifestXml_(args) {
  const titleXml = xmlEscape_(args.courseTitle);
  const createdDateXml = xmlEscape_(args.createdDate);

  const orgItemsXml = buildOrganizationsXml_(
    args.modules,
    args.orgIdentifierRefOverrides || {}
  );

  const resourcesXmlParts = [];

  // Course settings resource
  resourcesXmlParts.push(
    '    <resource identifier="' +
      xmlEscape_(args.courseSettingsId) +
      '" type="associatedcontent/imscc_xmlv1p1/learning-application-resource" href="course_settings/canvas_export.txt">\n' +
      '      <file href="course_settings/course_settings.xml"/>\n' +
      '      <file href="course_settings/module_meta.xml"/>\n' +
      '      <file href="course_settings/assignment_groups.xml"/>\n' +
      '      <file href="course_settings/files_meta.xml"/>\n' +
      '      <file href="course_settings/context.xml"/>\n' +
      '      <file href="course_settings/media_tracks.xml"/>\n' +
      '      <file href="course_settings/canvas_export.txt"/>\n' +
      "    </resource>"
  );

  // Wiki pages
  for (let i = 0; i < args.pages.length; i++) {
    const p = args.pages[i];
    resourcesXmlParts.push(
      '    <resource identifier="' +
        xmlEscape_(p.identifier) +
        '" type="webcontent" href="wiki_content/' +
        xmlEscape_(p.fileName) +
        '">\n' +
        '      <file href="wiki_content/' +
        xmlEscape_(p.fileName) +
        '"/>\n' +
        "    </resource>"
    );
  }

  // Assignments
  for (let i = 0; i < args.assignments.length; i++) {
    const a = args.assignments[i];
    resourcesXmlParts.push(
      '    <resource identifier="' +
        xmlEscape_(a.identifier) +
        '" type="associatedcontent/imscc_xmlv1p1/learning-application-resource" href="' +
        xmlEscape_(a.identifier) +
        "/" +
        xmlEscape_(a.fileName) +
        '">\n' +
        '      <file href="' +
        xmlEscape_(a.identifier) +
        "/" +
        xmlEscape_(a.fileName) +
        '"/>\n' +
        '      <file href="' +
        xmlEscape_(a.identifier) +
        '/assignment_settings.xml"/>\n' +
        "    </resource>"
    );
  }

  // External URLs
  for (let i = 0; i < args.webLinks.length; i++) {
    const wl = args.webLinks[i];
    resourcesXmlParts.push(
      '    <resource identifier="' +
        xmlEscape_(wl.identifier) +
        '" type="imswl_xmlv1p1">\n' +
        '      <file href="' +
        xmlEscape_(wl.identifier) +
        '.xml"/>\n' +
        "    </resource>"
    );
  }

  // Images
  for (let i = 0; i < args.images.length; i++) {
    const img = args.images[i];
    resourcesXmlParts.push(
      '    <resource type="webcontent" identifier="' +
        xmlEscape_(img.identifier) +
        '" href="' +
        xmlEscape_(img.path) +
        '">\n' +
        '      <file href="' +
        xmlEscape_(img.path) +
        '"/>\n' +
        "    </resource>"
    );
  }

  const resourcesXml = resourcesXmlParts.join("\n");

  return (
    '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<manifest identifier="' +
    xmlEscape_(args.manifestId) +
    '" xmlns="http://www.imsglobal.org/xsd/imsccv1p1/imscp_v1p1" xmlns:lom="http://ltsc.ieee.org/xsd/imsccv1p1/LOM/resource" xmlns:lomimscc="http://ltsc.ieee.org/xsd/imsccv1p1/LOM/manifest" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:schemaLocation="http://www.imsglobal.org/xsd/imsccv1p1/imscp_v1p1 http://www.imsglobal.org/profile/cc/ccv1p1/ccv1p1_imscp_v1p2_v1p0.xsd http://ltsc.ieee.org/xsd/imsccv1p1/LOM/resource http://www.imsglobal.org/profile/cc/ccv1p1/LOM/ccv1p1_lomresource_v1p0.xsd http://ltsc.ieee.org/xsd/imsccv1p1/LOM/manifest http://www.imsglobal.org/profile/cc/ccv1p1/LOM/ccv1p1_lommanifest_v1p0.xsd">\n' +
    "  <metadata>\n" +
    "    <schema>IMS Common Cartridge</schema>\n" +
    "    <schemaversion>1.1.0</schemaversion>\n" +
    "    <lomimscc:lom>\n" +
    "      <lomimscc:general>\n" +
    "        <lomimscc:title>\n" +
    "          <lomimscc:string>" +
    titleXml +
    "</lomimscc:string>\n" +
    "        </lomimscc:title>\n" +
    "      </lomimscc:general>\n" +
    "      <lomimscc:lifeCycle>\n" +
    "        <lomimscc:contribute>\n" +
    "          <lomimscc:date>\n" +
    "            <lomimscc:dateTime>" +
    createdDateXml +
    "</lomimscc:dateTime>\n" +
    "          </lomimscc:date>\n" +
    "        </lomimscc:contribute>\n" +
    "      </lomimscc:lifeCycle>\n" +
    "      <lomimscc:rights>\n" +
    "        <lomimscc:copyrightAndOtherRestrictions>\n" +
    "          <lomimscc:value>yes</lomimscc:value>\n" +
    "        </lomimscc:copyrightAndOtherRestrictions>\n" +
    "        <lomimscc:description>\n" +
    "          <lomimscc:string>Private (Copyrighted) - http://en.wikipedia.org/wiki/Copyright</lomimscc:string>\n" +
    "        </lomimscc:description>\n" +
    "      </lomimscc:rights>\n" +
    "    </lomimscc:lom>\n" +
    "  </metadata>\n" +
    "  <organizations>\n" +
    orgItemsXml +
    "  </organizations>\n" +
    "  <resources>\n" +
    resourcesXml +
    "\n" +
    "  </resources>\n" +
    "</manifest>\n"
  );
}

function buildOrganizationsXml_(modules, orgIdentifierRefOverrides) {
  const moduleItemsXml = [];

  for (let i = 0; i < modules.length; i++) {
    const m = modules[i];
    const itemsXml = [];

    for (let j = 0; j < m.items.length; j++) {
      const it = m.items[j];
      const ref = buildOrganizationIdentifierRef_(it, orgIdentifierRefOverrides);
      itemsXml.push(
        '          <item identifier="' +
          xmlEscape_(it.identifier) +
          '"' +
          ref +
          ">\n" +
          "            <title>" +
          xmlEscape_(it.title) +
          "</title>\n" +
          "          </item>"
      );
    }

    moduleItemsXml.push(
      '        <item identifier="' +
        xmlEscape_(m.identifier) +
        '">\n' +
        "          <title>" +
        xmlEscape_(m.title) +
        "</title>\n" +
        (itemsXml.length ? itemsXml.join("\n") + "\n" : "") +
        "        </item>"
    );
  }

  return (
    '    <organization identifier="org_1" structure="rooted-hierarchy">\n' +
    '      <item identifier="LearningModules">\n' +
    (moduleItemsXml.length ? moduleItemsXml.join("\n") + "\n" : "") +
    "      </item>\n" +
    "    </organization>\n"
  );
}

function buildOrganizationIdentifierRef_(moduleItem, overrides) {
  if (moduleItem.content_type === "Assignment" || moduleItem.content_type === "WikiPage") {
    return ' identifierref="' + xmlEscape_(moduleItem.identifierref) + '"';
  }
  if (moduleItem.content_type === "ExternalUrl") {
    const override = overrides && overrides[moduleItem.identifier];
    if (override) return ' identifierref="' + xmlEscape_(override) + '"';
    return "";
  }
  return "";
}

function buildModuleMetaXml_(modules) {
  const moduleXmlParts = [];
  for (let i = 0; i < modules.length; i++) {
    const m = modules[i];
    const itemXmlParts = [];
    for (let j = 0; j < m.items.length; j++) {
      const it = m.items[j];

      if (it.content_type === "Assignment" || it.content_type === "WikiPage") {
        itemXmlParts.push(
          '      <item identifier="' +
            xmlEscape_(it.identifier) +
            '">\n' +
            "        <content_type>" +
            xmlEscape_(it.content_type) +
            "</content_type>\n" +
            "        <workflow_state>" +
            xmlEscape_(it.workflow_state || "active") +
            "</workflow_state>\n" +
            "        <title>" +
            xmlEscape_(it.title) +
            "</title>\n" +
            "        <identifierref>" +
            xmlEscape_(it.identifierref) +
            "</identifierref>\n" +
            "        <position>" +
            xmlEscape_(String(it.position)) +
            "</position>\n" +
            "        <new_tab/>\n" +
            "        <indent>" +
            xmlEscape_(String(it.indent || 0)) +
            "</indent>\n" +
            "        <link_settings_json>null</link_settings_json>\n" +
            "      </item>"
        );
      } else if (it.content_type === "ExternalUrl") {
        itemXmlParts.push(
          '      <item identifier="' +
            xmlEscape_(it.identifier) +
            '">\n' +
            "        <content_type>ExternalUrl</content_type>\n" +
            "        <workflow_state>" +
            xmlEscape_(it.workflow_state || "active") +
            "</workflow_state>\n" +
            "        <title>" +
            xmlEscape_(it.title) +
            "</title>\n" +
            "        <identifierref>" +
            xmlEscape_(it.identifierref) +
            "</identifierref>\n" +
            "        <url>" +
            xmlEscape_(it.url || "") +
            "</url>\n" +
            "        <position>" +
            xmlEscape_(String(it.position)) +
            "</position>\n" +
            (it.new_tab ? "        <new_tab>true</new_tab>\n" : "        <new_tab/>\n") +
            "        <indent>" +
            xmlEscape_(String(it.indent || 0)) +
            "</indent>\n" +
            "        <link_settings_json>null</link_settings_json>\n" +
            "      </item>"
        );
      } else if (it.content_type === "ContextModuleSubHeader") {
        itemXmlParts.push(
          '      <item identifier="' +
            xmlEscape_(it.identifier) +
            '">\n' +
            "        <content_type>ContextModuleSubHeader</content_type>\n" +
            "        <workflow_state>" +
            xmlEscape_(it.workflow_state || "active") +
            "</workflow_state>\n" +
            "        <title>" +
            xmlEscape_(it.title) +
            "</title>\n" +
            "        <position>" +
            xmlEscape_(String(it.position)) +
            "</position>\n" +
            "        <new_tab/>\n" +
            "        <indent>" +
            xmlEscape_(String(it.indent || 0)) +
            "</indent>\n" +
            "        <link_settings_json>null</link_settings_json>\n" +
            "      </item>"
        );
      }
    }

    moduleXmlParts.push(
      '  <module identifier="' +
        xmlEscape_(m.identifier) +
        '">\n' +
        "    <title>" +
        xmlEscape_(m.title) +
        "</title>\n" +
        "    <workflow_state>" +
        xmlEscape_(m.workflow_state || "active") +
        "</workflow_state>\n" +
        "    <position>" +
        xmlEscape_(String(m.position)) +
        "</position>\n" +
        "    <require_sequential_progress>false</require_sequential_progress>\n" +
        "    <locked>false</locked>\n" +
        "    <items>\n" +
        (itemXmlParts.length ? itemXmlParts.join("\n") + "\n" : "") +
        "    </items>\n" +
        "  </module>"
    );
  }

  return (
    '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<modules xmlns="http://canvas.instructure.com/xsd/cccv1p0" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:schemaLocation="http://canvas.instructure.com/xsd/cccv1p0 https://canvas.instructure.com/xsd/cccv1p0.xsd">\n' +
    (moduleXmlParts.length ? moduleXmlParts.join("\n") + "\n" : "") +
    "</modules>\n"
  );
}

function buildCourseSettingsXml_(args) {
  // This is mostly copied from `test-uploader-export.imscc` for compatibility.
  return (
    '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<course identifier="' +
    xmlEscape_(args.identifier) +
    '" xmlns="http://canvas.instructure.com/xsd/cccv1p0" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:schemaLocation="http://canvas.instructure.com/xsd/cccv1p0 https://canvas.instructure.com/xsd/cccv1p0.xsd">\n' +
    "  <title>" +
    xmlEscape_(args.title) +
    "</title>\n" +
    "  <course_code>" +
    xmlEscape_(args.courseCode || "DOC") +
    "</course_code>\n" +
    "  <start_at/>\n" +
    "  <conclude_at/>\n" +
    "  <tab_configuration>" +
    xmlEscape_(args.tabConfigurationJson || "[]") +
    "</tab_configuration>\n" +
    "  <allow_student_wiki_edits>false</allow_student_wiki_edits>\n" +
    "  <lock_all_announcements>false</lock_all_announcements>\n" +
    "  <allow_student_organized_groups>true</allow_student_organized_groups>\n" +
    "  <default_view>" +
    xmlEscape_(args.defaultView || "modules") +
    "</default_view>\n" +
    "  <usage_rights_required>false</usage_rights_required>\n" +
    "  <restrict_student_future_view>true</restrict_student_future_view>\n" +
    "  <restrict_student_past_view>false</restrict_student_past_view>\n" +
    "  <homeroom_course>false</homeroom_course>\n" +
    "  <horizon_course>false</horizon_course>\n" +
    "  <career_learning_library_only>false</career_learning_library_only>\n" +
    "  <conditional_release>false</conditional_release>\n" +
    "  <default_due_time>" +
    xmlEscape_(args.defaultDueTime || "09:00:00") +
    "</default_due_time>\n" +
    "  <content_library>false</content_library>\n" +
    "  <grading_standard_enabled>false</grading_standard_enabled>\n" +
    "  <storage_quota>1048576000000</storage_quota>\n" +
    "  <overridden_course_visibility/>\n" +
    "  <root_account_uuid>" +
    xmlEscape_(args.rootAccountUuid || "") +
    "</root_account_uuid>\n" +
    "  <default_post_policy>\n" +
    "    <post_manually>false</post_manually>\n" +
    "  </default_post_policy>\n" +
    "  <enable_course_paces>false</enable_course_paces>\n" +
    "</course>\n"
  );
}

function buildAssignmentGroupsXml_(assignmentGroupId, title) {
  return (
    '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<assignmentGroups xmlns="http://canvas.instructure.com/xsd/cccv1p0" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:schemaLocation="http://canvas.instructure.com/xsd/cccv1p0 https://canvas.instructure.com/xsd/cccv1p0.xsd">\n' +
    '  <assignmentGroup identifier="' +
    xmlEscape_(assignmentGroupId) +
    '">\n' +
    "    <title>" +
    xmlEscape_(title || "Assignments") +
    "</title>\n" +
    "    <position>1</position>\n" +
    "    <group_weight>0.0</group_weight>\n" +
    "  </assignmentGroup>\n" +
    "</assignmentGroups>\n"
  );
}

function buildFilesMetaXml_(images) {
  const fileParts = [];
  for (let i = 0; i < images.length; i++) {
    const img = images[i];
    fileParts.push(
      '    <file identifier="' +
        xmlEscape_(img.identifier) +
        '">\n' +
        "      <hidden>true</hidden>\n" +
        "      <display_name>" +
        xmlEscape_(img.fileName) +
        "</display_name>\n" +
        "      <category>uncategorized</category>\n" +
        "    </file>"
    );
  }

  return (
    '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<fileMeta xmlns="http://canvas.instructure.com/xsd/cccv1p0" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:schemaLocation="http://canvas.instructure.com/xsd/cccv1p0 https://canvas.instructure.com/xsd/cccv1p0.xsd">\n' +
    "  <folders>\n" +
    '    <folder path="Uploaded Media">\n' +
    "      <hidden>true</hidden>\n" +
    "    </folder>\n" +
    "  </folders>\n" +
    "  <files>\n" +
    (fileParts.length ? fileParts.join("\n") + "\n" : "") +
    "  </files>\n" +
    "</fileMeta>\n"
  );
}

function buildContextXml_(args) {
  return (
    '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<context_info xmlns="http://canvas.instructure.com/xsd/cccv1p0" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:schemaLocation="http://canvas.instructure.com/xsd/cccv1p0 https://canvas.instructure.com/xsd/cccv1p0.xsd">\n' +
    "  <course_id>" +
    xmlEscape_(args.courseId || "0") +
    "</course_id>\n" +
    "  <course_name>" +
    xmlEscape_(args.courseName || "") +
    "</course_name>\n" +
    "  <root_account_id>" +
    xmlEscape_(args.rootAccountId || "") +
    "</root_account_id>\n" +
    "  <root_account_name>" +
    xmlEscape_(args.rootAccountName || "") +
    "</root_account_name>\n" +
    "  <root_account_uuid>" +
    xmlEscape_(args.rootAccountUuid || "") +
    "</root_account_uuid>\n" +
    "  <canvas_domain>" +
    xmlEscape_(args.canvasDomain || "") +
    "</canvas_domain>\n" +
    "</context_info>\n"
  );
}

function buildMediaTracksXml_() {
  return (
    '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<media_tracks xmlns="http://canvas.instructure.com/xsd/cccv1p0" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:schemaLocation="http://canvas.instructure.com/xsd/cccv1p0 https://canvas.instructure.com/xsd/cccv1p0.xsd">\n' +
    "</media_tracks>\n"
  );
}

function buildWebLinkXml_(title, url) {
  return (
    '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<webLink xmlns="http://www.imsglobal.org/xsd/imsccv1p1/imswl_v1p1" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:schemaLocation="http://www.imsglobal.org/xsd/imsccv1p1/imswl_v1p1 http://www.imsglobal.org/profile/cc/ccv1p1/ccv1p1_imswl_v1p1.xsd">\n' +
    "  <title>" +
    xmlEscape_(title || "") +
    "</title>\n" +
    '  <url href="' +
    xmlEscape_(url || "") +
    '"/>\n' +
    "</webLink>\n"
  );
}

function buildAssignmentSettingsXml_(args) {
  const dueAt = args.dueInfo ? args.dueInfo.dueAtUtc : "";
  const allDayDate = args.dueInfo ? args.dueInfo.allDayDate : "";

  const pointsPossible = String(args.pointsPossible || "").trim();
  const includePoints = pointsPossible !== "";

  const gradingType = String(args.gradingType || "not_graded").trim();
  const submissionTypes = String(args.submissionTypes || "not_graded").trim();

  return (
    '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<assignment identifier="' +
    xmlEscape_(args.identifier) +
    '" xmlns="http://canvas.instructure.com/xsd/cccv1p0" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:schemaLocation="http://canvas.instructure.com/xsd/cccv1p0 https://canvas.instructure.com/xsd/cccv1p0.xsd">\n' +
    "  <title>" +
    xmlEscape_(args.title || "") +
    "</title>\n" +
    "  <time_zone_edited>" +
    xmlEscape_(args.timeZoneEditedLabel || "Eastern Time (US & Canada)") +
    "</time_zone_edited>\n" +
    "  <due_at>" +
    xmlEscape_(dueAt) +
    "</due_at>\n" +
    "  <lock_at/>\n" +
    "  <unlock_at/>\n" +
    "  <module_locked>false</module_locked>\n" +
    "  <all_day_date>" +
    xmlEscape_(allDayDate) +
    "</all_day_date>\n" +
    "  <assignment_group_identifierref>" +
    xmlEscape_(args.assignmentGroupId) +
    "</assignment_group_identifierref>\n" +
    "  <workflow_state>" +
    xmlEscape_(args.workflowState || "published") +
    "</workflow_state>\n" +
    "  <assignment_overrides>\n" +
    "  </assignment_overrides>\n" +
    "  <allowed_extensions></allowed_extensions>\n" +
    "  <has_group_category>false</has_group_category>\n" +
    (includePoints
      ? "  <points_possible>" + xmlEscape_(pointsPossible) + "</points_possible>\n"
      : "") +
    "  <grading_type>" +
    xmlEscape_(gradingType) +
    "</grading_type>\n" +
    "  <all_day>false</all_day>\n" +
    "  <submission_types>" +
    xmlEscape_(submissionTypes) +
    "</submission_types>\n" +
    "  <position>" +
    xmlEscape_(String(args.position || 1)) +
    "</position>\n" +
    "  <turnitin_enabled>false</turnitin_enabled>\n" +
    "  <vericite_enabled>false</vericite_enabled>\n" +
    "  <peer_review_count>0</peer_review_count>\n" +
    "  <peer_reviews>false</peer_reviews>\n" +
    "  <automatic_peer_reviews>false</automatic_peer_reviews>\n" +
    "  <anonymous_peer_reviews>false</anonymous_peer_reviews>\n" +
    "  <grade_group_students_individually>false</grade_group_students_individually>\n" +
    "  <freeze_on_copy>false</freeze_on_copy>\n" +
    "  <omit_from_final_grade>false</omit_from_final_grade>\n" +
    "  <hide_in_gradebook>false</hide_in_gradebook>\n" +
    "  <intra_group_peer_reviews>false</intra_group_peer_reviews>\n" +
    "  <only_visible_to_overrides>false</only_visible_to_overrides>\n" +
    "  <post_to_sis>false</post_to_sis>\n" +
    "  <moderated_grading>false</moderated_grading>\n" +
    "  <grader_count>0</grader_count>\n" +
    "  <grader_comments_visible_to_graders>true</grader_comments_visible_to_graders>\n" +
    "  <anonymous_grading>false</anonymous_grading>\n" +
    "  <graders_anonymous_to_graders>false</graders_anonymous_to_graders>\n" +
    "  <grader_names_visible_to_final_grader>true</grader_names_visible_to_final_grader>\n" +
    "  <anonymous_instructor_annotations>false</anonymous_instructor_annotations>\n" +
    "  <post_policy>\n" +
    "    <post_manually>false</post_manually>\n" +
    "  </post_policy>\n" +
    "</assignment>\n"
  );
}

/**
 * -----------------------------
 * Helpers (IDs, slugs, dates, images)
 * -----------------------------
 */

function createIdContext_() {
  return {
    orgIdentifierRefOverrides: {},
    setOrgIdentifierRef: function (moduleItemIdentifier, resourceIdentifier) {
      this.orgIdentifierRefOverrides[moduleItemIdentifier] = resourceIdentifier;
    },
  };
}

function createSlugger_() {
  const seen = {};
  return {
    slug: function (input) {
      const base = slugify_(input || "item");
      if (!seen[base]) {
        seen[base] = 1;
        return base;
      }
      seen[base] += 1;
      return base + "-" + seen[base];
    },
  };
}

function slugify_(input) {
  const s = String(input || "")
    .trim()
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
  return s || "item";
}

function makeGid_(seed) {
  return "g" + md5Hex_(String(seed || ""));
}

function md5Hex_(s) {
  const raw = Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, s, Utilities.Charset.UTF_8);
  return bytesToHex_(raw);
}

function bytesToHex_(bytes) {
  const hex = [];
  for (let i = 0; i < bytes.length; i++) {
    const b = (bytes[i] + 256) % 256;
    hex.push(("0" + b.toString(16)).slice(-2));
  }
  return hex.join("");
}

function createImageCollector_() {
  let nextIndex = 0;
  /** @type {{[digest:string]: any}} */
  const byDigest = {};
  /** @type {any[]} */
  const images = [];

  function nextFileName_(contentType) {
    const ext = extensionForContentType_(contentType);
    const base = nextIndex === 0 ? "image" : "image-" + nextIndex;
    nextIndex++;
    return base + "." + ext;
  }

  return {
    addInlineImage: function (inlineImage) {
      const blob = inlineImage.getBlob();
      const bytes = blob.getBytes();
      const digest = bytesToHex_(
        Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, bytes)
      );
      if (byDigest[digest]) return byDigest[digest];

      const fileName = nextFileName_(blob.getContentType());
      const path = "web_resources/Uploaded Media/" + fileName;
      const identifier = makeGid_("file:" + fileName);

      const info = {
        identifier: identifier,
        fileName: fileName,
        path: path,
        blob: blob.copyBlob().setName(path),
      };

      byDigest[digest] = info;
      images.push(info);
      return info;
    },
    getImages: function () {
      return images;
    },
  };
}

function extensionForContentType_(contentType) {
  const ct = String(contentType || "").toLowerCase();
  if (ct.indexOf("png") !== -1) return "png";
  if (ct.indexOf("jpeg") !== -1 || ct.indexOf("jpg") !== -1) return "jpg";
  if (ct.indexOf("gif") !== -1) return "gif";
  if (ct.indexOf("webp") !== -1) return "webp";
  return "png";
}

function parseDueMetadata_(dueString, timeZone) {
  const original = String(dueString || "").trim();
  if (!original) return null;

  const tz = timeZone || "UTC";
  const parts = parseFlexibleLocalDateTimeParts_(original, {
    defaultHour: 9,
    defaultMinute: 0,
    timeZone: tz,
  });
  if (!parts) return null;

  const date = dateFromLocalTime_(parts.year, parts.month, parts.day, parts.hour, parts.minute, tz);
  return {
    dueAtUtc: Utilities.formatDate(date, "UTC", "yyyy-MM-dd'T'HH:mm:ss"),
    allDayDate: Utilities.formatDate(date, tz, "yyyy-MM-dd"),
  };
}

function parseFlexibleLocalDateTimeParts_(input, options) {
  const defaultHour = options && typeof options.defaultHour === "number" ? options.defaultHour : 9;
  const defaultMinute = options && typeof options.defaultMinute === "number" ? options.defaultMinute : 0;
  const timeZone = (options && options.timeZone) || "UTC";

  const s = normalizeDateTimeInput_(input);
  if (!s) return null;

  // US-style: M/D/YYYY (or with - or . separators)
  let m = s.match(/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{2,4})(?:\s+(.*))?$/);
  if (m) {
    const month = Number(m[1]);
    const day = Number(m[2]);
    const year = normalizeYear_(m[3]);
    const time = parseTimePart_(m[4], defaultHour, defaultMinute);
    if (!isValidYmd_(year, month, day)) return null;
    return { year: year, month: month, day: day, hour: time.hour, minute: time.minute };
  }

  // ISO-ish: YYYY-MM-DD (or with / or .) with optional time.
  m = s.match(/^(\d{4})[\/.-](\d{1,2})[\/.-](\d{1,2})(?:[ T](.*))?$/);
  if (m) {
    const year = Number(m[1]);
    const month = Number(m[2]);
    const day = Number(m[3]);
    const time = parseTimePart_(m[4], defaultHour, defaultMinute);
    if (!isValidYmd_(year, month, day)) return null;
    return { year: year, month: month, day: day, hour: time.hour, minute: time.minute };
  }

  // Month name formats: "Apr 23, 2026" or "April 23 2026"
  m = s.match(
    /^(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:tember)?|sept(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+(\d{1,2})(?:st|nd|rd|th)?\s+(\d{4})(?:\s+(.*))?$/i
  );
  if (m) {
    const month = monthNameToNumber_(m[1]);
    const day = Number(m[2]);
    const year = Number(m[3]);
    const time = parseTimePart_(m[4], defaultHour, defaultMinute);
    if (!month || !isValidYmd_(year, month, day)) return null;
    return { year: year, month: month, day: day, hour: time.hour, minute: time.minute };
  }

  // "23 Apr 2026"
  m = s.match(
    /^(\d{1,2})(?:st|nd|rd|th)?\s+(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:tember)?|sept(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+(\d{4})(?:\s+(.*))?$/i
  );
  if (m) {
    const day = Number(m[1]);
    const month = monthNameToNumber_(m[2]);
    const year = Number(m[3]);
    const time = parseTimePart_(m[4], defaultHour, defaultMinute);
    if (!month || !isValidYmd_(year, month, day)) return null;
    return { year: year, month: month, day: day, hour: time.hour, minute: time.minute };
  }

  // Fallback: let JS parse it (best-effort).
  const parsed = new Date(input);
  if (isNaN(parsed.getTime())) return null;

  const hasTime = hasExplicitTimeInString_(s);
  const year = Number(Utilities.formatDate(parsed, timeZone, "yyyy"));
  const month = Number(Utilities.formatDate(parsed, timeZone, "MM"));
  const day = Number(Utilities.formatDate(parsed, timeZone, "dd"));
  const hour = hasTime ? Number(Utilities.formatDate(parsed, timeZone, "HH")) : defaultHour;
  const minute = hasTime ? Number(Utilities.formatDate(parsed, timeZone, "mm")) : defaultMinute;
  if (!isValidYmd_(year, month, day)) return null;
  return { year: year, month: month, day: day, hour: hour, minute: minute };
}

function normalizeDateTimeInput_(input) {
  return String(input || "")
    .replace(/\u00a0/g, " ")
    .replace(/,/g, " ")
    .replace(/\bat\b/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function normalizeYear_(yearString) {
  const y = Number(String(yearString || "").trim());
  if (!y) return y;
  if (y >= 100) return y;
  return 2000 + y;
}

function monthNameToNumber_(name) {
  const raw = String(name || "").trim().toLowerCase();
  const key = raw.length >= 3 ? raw.slice(0, 3) : raw;
  const map = {
    jan: 1,
    feb: 2,
    mar: 3,
    apr: 4,
    may: 5,
    jun: 6,
    jul: 7,
    aug: 8,
    sep: 9,
    oct: 10,
    nov: 11,
    dec: 12,
  };
  return map[key] || null;
}

function parseTimePart_(timePart, defaultHour, defaultMinute) {
  let hour = defaultHour;
  let minute = defaultMinute;

  if (timePart === undefined || timePart === null) return { hour: hour, minute: minute };

  let t = String(timePart || "")
    .replace(/\u00a0/g, " ")
    .replace(/\./g, "") // a.m. -> am
    .trim();
  if (!t) return { hour: hour, minute: minute };

  t = t.replace(/^t/i, "").trim(); // ISO "T09:00"
  t = t.replace(/^\bat\s+/i, "").trim();
  t = t.replace(/\s+/g, " ");
  t = t.replace(/(\d)\.(\d)/g, "$1:$2"); // 9.30 -> 9:30

  // Strip common timezone tokens (we treat due dates as local in the configured TZ).
  t = t.replace(/\b(ET|EST|EDT|CT|CST|CDT|MT|MST|MDT|PT|PST|PDT|UTC|GMT)\b/gi, "").trim();

  let m = t.match(/(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/i);
  if (m) {
    hour = Number(m[1]);
    minute = m[2] ? Number(m[2]) : 0;
    const ampm = String(m[3] || "").toLowerCase();
    if (ampm === "pm" && hour < 12) hour += 12;
    if (ampm === "am" && hour === 12) hour = 0;
    if (!isValidTime_(hour, minute)) return { hour: defaultHour, minute: defaultMinute };
    return { hour: hour, minute: minute };
  }

  // 24h-ish: "13:30", "9:00", "9"
  m = t.match(/(\d{1,2})(?::(\d{2}))?/);
  if (!m) return { hour: hour, minute: minute };
  hour = Number(m[1]);
  minute = m[2] ? Number(m[2]) : 0;
  if (!isValidTime_(hour, minute)) return { hour: defaultHour, minute: defaultMinute };
  return { hour: hour, minute: minute };
}

function hasExplicitTimeInString_(s) {
  return /(\d{1,2}:\d{2})|(\d{1,2}\s*(am|pm)\b)/i.test(String(s || ""));
}

function isValidTime_(hour, minute) {
  return (
    typeof hour === "number" &&
    typeof minute === "number" &&
    hour >= 0 &&
    hour <= 23 &&
    minute >= 0 &&
    minute <= 59
  );
}

function isValidYmd_(year, month, day) {
  if (
    typeof year !== "number" ||
    typeof month !== "number" ||
    typeof day !== "number" ||
    !isFinite(year) ||
    !isFinite(month) ||
    !isFinite(day)
  ) {
    return false;
  }
  if (year < 1900 || year > 3000) return false;
  if (month < 1 || month > 12) return false;
  if (day < 1 || day > 31) return false;

  const dt = new Date(Date.UTC(year, month - 1, day));
  return (
    dt.getUTCFullYear() === year &&
    dt.getUTCMonth() === month - 1 &&
    dt.getUTCDate() === day
  );
}

function dateFromLocalTime_(year, month, day, hour, minute, timeZone) {
  // Convert "local time in `timeZone`" -> a Date instance (UTC epoch).
  // This uses a small iterative correction based on formatted time in the target TZ.
  let utcMillis = Date.UTC(year, month - 1, day, hour, minute, 0);
  const desiredNaive = Date.UTC(year, month - 1, day, hour, minute, 0);

  for (let i = 0; i < 2; i++) {
    const formatted = Utilities.formatDate(new Date(utcMillis), timeZone, "yyyy-MM-dd HH:mm");
    const parts = formatted.split(/[- :]/).map(function (n) {
      return Number(n);
    });
    const fy = parts[0];
    const fm = parts[1];
    const fd = parts[2];
    const fh = parts[3];
    const fmin = parts[4];
    const formattedNaive = Date.UTC(fy, fm - 1, fd, fh, fmin, 0);
    utcMillis += desiredNaive - formattedNaive;
  }

  return new Date(utcMillis);
}

function getAllParagraphs_(container) {
  /** @type {GoogleAppsScript.Document.Paragraph[]} */
  const out = [];
  collectParagraphsRecursive_(container, out);
  return out;
}

function collectParagraphsRecursive_(element, out) {
  if (!element) return;

  const type = element.getType ? element.getType() : null;
  if (type === DocumentApp.ElementType.PARAGRAPH) {
    out.push(element.asParagraph());
    return;
  }
  if (type === DocumentApp.ElementType.LIST_ITEM) {
    out.push(element.asListItem());
    return;
  }

  if (type === DocumentApp.ElementType.TABLE) {
    const table = element.asTable();
    for (let r = 0; r < table.getNumRows(); r++) {
      const row = table.getRow(r);
      for (let c = 0; c < row.getNumCells(); c++) {
        collectParagraphsRecursive_(row.getCell(c), out);
      }
    }
    return;
  }

  if (element.getNumChildren) {
    const n = element.getNumChildren();
    for (let i = 0; i < n; i++) {
      collectParagraphsRecursive_(element.getChild(i), out);
    }
  }
}

function escapeHtml_(s) {
  return String(s || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/\"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function escapeHtmlAttribute_(s) {
  // Attributes are HTML-escaped, not URL-encoded.
  return escapeHtml_(s);
}

function xmlEscape_(s) {
  // XML is similar to HTML entity escaping for our usage.
  return escapeHtml_(s);
}
