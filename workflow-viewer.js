// The HighLevel app changes routes without reloading the document. Resolve
// the workflow on demand, without timers or modifications to the app's history.
let workflowPanelElement = null;
let workflowRevision = 0;

function currentWorkflow() {
  const {locationId} = GHLCommands.context(window.location.href);
  const match = window.location.pathname.match(/^\/(?:v2\/)?location\/[^/]+\/(?:automation\/)?workflow\/([^/]+)(?:\/|$)/);
  if (!locationId || !match || !GHLCommands.validId(match[1]) || match[1] === "list") return null;
  return {locationId, workflowId: match[1]};
}

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (sender.id !== chrome.runtime.id) return;
  if (request?.action === "getWorkflowId") {
    sendResponse({workflowId: currentWorkflow()?.workflowId || null});
  } else if (request?.action === "openWorkflowAnalysis") {
    const workflow = currentWorkflow();
    if (!workflow || (request.workflowId && request.workflowId !== workflow.workflowId)) {
      sendResponse({success: false, error: "Open the intended workflow first."});
      return;
    }
    openWorkflowPanel(workflow);
    sendResponse({success: true});
  } else if (request?.action === "exportAllWorkflows") {
    exportAllWorkflows(request.locationId, request.includeAI === true)
      .then(counts => sendResponse({success: true, ...counts}),
        error => sendResponse({success: false, error: error.message}));
    return true;
  }
});

window.navigation?.addEventListener("currententrychange", closeWorkflowPanel);
window.addEventListener("popstate", closeWorkflowPanel);

function createWorkflowPanel() {
  if (workflowPanelElement?.isConnected) return workflowPanelElement;
  const panel = document.createElement("aside");
  panel.id = "ghl-workflow-panel";
  panel.setAttribute("aria-label", "Workflow analysis");
  panel.setAttribute("data-ghl-utils", "true");

  panel.innerHTML = `
    <div class="ghl-wf-header">
      <h2>Workflow Analysis</h2>
      <div class="ghl-wf-header-actions">
        <button class="ghl-wf-btn" id="ghl-wf-refresh">↻ Refresh</button>
        <button class="ghl-wf-close" id="ghl-wf-close" aria-label="Close analysis">&times;</button>
      </div>
    </div>
    <div class="ghl-wf-content" id="ghl-wf-content">
      <div class="ghl-wf-loading">
        <div style="text-align: center;">
          <div class="ghl-wf-spinner"></div>
          <div>Loading workflow data...</div>
        </div>
      </div>
    </div>
  `;

  // Ensure panel is appended to body (not inside Vue app)
  document.body.appendChild(panel);
  workflowPanelElement = panel;

  panel.querySelector("#ghl-wf-close").addEventListener("click", closeWorkflowPanel);
  panel.querySelector("#ghl-wf-refresh").addEventListener("click", () => {
    const workflow = currentWorkflow();
    if (workflow) openWorkflowPanel(workflow);
    else closeWorkflowPanel();
  });
  return panel;
}

function closeWorkflowPanel() {
  workflowRevision++;
  workflowPanelElement?.remove();
  workflowPanelElement = null;
}

async function openWorkflowPanel({locationId, workflowId}) {
  const panel = createWorkflowPanel();
  panel.classList.add("visible");
  const contentDiv = panel.querySelector("#ghl-wf-content");
  const revision = ++workflowRevision;
  const stillCurrent = () => {
    const current = currentWorkflow();
    return revision === workflowRevision && panel.isConnected &&
      current?.locationId === locationId && current?.workflowId === workflowId;
  };

  // Show loading state
  contentDiv.innerHTML = `
    <div class="ghl-wf-loading">
      <div style="text-align: center;">
        <div class="ghl-wf-spinner"></div>
        <div>Fetching workflow data...</div>
      </div>
    </div>
  `;

  try {
    const endpoint = `/workflow/${locationId}/${workflowId}?includeScheduledPauseInfo=true`;
    const response = await window.ghlUtilsRevex.get(endpoint);
    if (!stillCurrent()) return;
    const workflowData = response.data;
    if (!workflowData || (workflowData.locationId && workflowData.locationId !== locationId)) {
      throw new Error("No workflow data found for this location.");
    }

    const analysis = window.analyzeGHLWorkflowComplete(workflowData);
    analysis.aiAnalysis = await analyzeWorkflowWithAI(workflowData, stillCurrent);
    if (stillCurrent()) displayWorkflowAnalysis(analysis);
  } catch (error) {
    if (!stillCurrent()) return;
    const message = document.createElement("div");
    message.className = "ghl-wf-error";
    message.textContent = "Could not load workflow. " + error.message;
    contentDiv.replaceChildren(message);
  }
}

// Format AI concerns text to HTML
function formatAIConcerns(text) {
  if (!text) return "";

  // Split by lines
  let lines = text.split("\n");
  let html = '<ul style="margin: 0; padding-left: 20px;">';

  lines.forEach((line) => {
    const trimmed = line.trim();
    if (!trimmed) return;

    // Remove leading dash and asterisks
    let cleaned = trimmed.replace(/^[-•]\s*\*\*/, "").replace(/\*\*:?\s*/g, "");

    // Check if line starts with bullet/dash
    if (trimmed.startsWith("-") || trimmed.startsWith("•")) {
      // Extract the concern category if it exists (text before first colon)
      const colonIndex = cleaned.indexOf(":");
      if (colonIndex > 0 && colonIndex < 50) {
        const category = cleaned.substring(0, colonIndex);
        const description = cleaned.substring(colonIndex + 1).trim();
        html += `<li style="margin-bottom: 8px;"><strong style="color: #dc2626;">${escapeHtml(
          category
        )}:</strong> ${escapeHtml(description)}</li>`;
      } else {
        html += `<li style="margin-bottom: 8px;">${escapeHtml(cleaned)}</li>`;
      }
    } else if (cleaned) {
      // Not a bullet point, just add as paragraph
      html += `<p style="margin: 8px 0;">${escapeHtml(cleaned)}</p>`;
    }
  });

  html += "</ul>";
  return html;
}

// Display workflow analysis
function displayWorkflowAnalysis(analysis) {
  const contentDiv = workflowPanelElement.querySelector("#ghl-wf-content");

  const html = `
    <!-- Basic Info -->
    <div class="ghl-wf-section">
      <div class="ghl-wf-section-title">Workflow Info</div>
      <div class="ghl-wf-info-grid">
        <div class="ghl-wf-info-row">
          <span class="ghl-wf-info-label">Name:</span>
          <span class="ghl-wf-info-value">${escapeHtml(
            analysis.workflowName
          )}</span>
        </div>
        <div class="ghl-wf-info-row">
          <span class="ghl-wf-info-label">Status:</span>
          <span class="ghl-wf-status ${analysis.status === "published" ? "published" : "draft"}">${escapeHtml(analysis.status)}</span>
        </div>
        <div class="ghl-wf-info-row">
          <span class="ghl-wf-info-label">Version:</span>
          <span class="ghl-wf-info-value">${escapeHtml(analysis.version)}</span>
        </div>
        <div class="ghl-wf-info-row">
          <span class="ghl-wf-info-label">Created:</span>
          <span class="ghl-wf-info-value">${formatDate(
            analysis.createdAt
          )}</span>
        </div>
        <div class="ghl-wf-info-row">
          <span class="ghl-wf-info-label">Updated:</span>
          <span class="ghl-wf-info-value">${formatDate(
            analysis.updatedAt
          )}</span>
        </div>
      </div>
    </div>

    ${
      analysis.aiAnalysis
        ? `
    <!-- AI Analysis -->
    <div class="ghl-wf-section" style="background: #fff3ef; border-left: 4px solid #a3340d;">
      <div class="ghl-wf-section-title" style="color: #a3340d;">
        AI analysis
      </div>

      <div style="margin-bottom: 16px;">
        <div style="font-weight: 600; font-size: 13px; margin-bottom: 8px; color: #a3340d;">Flow Explanation</div>
        <div style="background: white; padding: 12px; border-radius: 6px; font-size: 13px; line-height: 1.6; color: #334155;">
          ${escapeHtml(analysis.aiAnalysis.flowExplanation)}
        </div>
      </div>

      <div>
        <div style="font-weight: 600; font-size: 13px; margin-bottom: 8px; color: #dc2626;">Potential Concerns</div>
        <div style="background: white; padding: 12px; border-radius: 6px; font-size: 13px; line-height: 1.6; color: #334155;">
          ${formatAIConcerns(analysis.aiAnalysis.concerns)}
        </div>
      </div>
    </div>
    `
        : ""
    }

    <!-- Summary Cards -->
    <div class="ghl-wf-section">
      <div class="ghl-wf-section-title">Quick Summary</div>
      <div class="ghl-wf-summary-grid">
        <div class="ghl-wf-summary-card">
          <span class="ghl-wf-summary-number">${analysis.actions.length}</span>
          <span class="ghl-wf-summary-label">Total Actions</span>
        </div>
        <div class="ghl-wf-summary-card">
          <span class="ghl-wf-summary-number">${
            analysis.conditions.length
          }</span>
          <span class="ghl-wf-summary-label">Conditions</span>
        </div>
        <div class="ghl-wf-summary-card">
          <span class="ghl-wf-summary-number">${
            analysis.messages.sms.length + analysis.messages.email.length
          }</span>
          <span class="ghl-wf-summary-label">Messages</span>
        </div>
        <div class="ghl-wf-summary-card">
          <span class="ghl-wf-summary-number">${analysis.tags.length}</span>
          <span class="ghl-wf-summary-label">Tags</span>
        </div>
      </div>
    </div>

    <!-- Actions -->
    <div class="ghl-wf-section">
      <div class="ghl-wf-section-title">
        Actions
        <span class="ghl-wf-badge">${analysis.actions.length}</span>
      </div>
      ${
        analysis.actions.length > 0
          ? analysis.actions
              .slice(0, 10)
              .map(
                (action) => `
          <div class="ghl-wf-action-item">
            <div class="ghl-wf-action-header">
              <div class="ghl-wf-action-name">${escapeHtml(action.name)}</div>
              <div class="ghl-wf-action-type">${escapeHtml(action.type)}</div>
            </div>
            <div class="ghl-wf-action-id">ID: ${escapeHtml(action.id)}</div>
          </div>
        `
              )
              .join("") +
            (analysis.actions.length > 10
              ? '<div class="ghl-wf-empty">...and ' +
                (analysis.actions.length - 10) +
                " more</div>"
              : "")
          : '<div class="ghl-wf-empty">No actions found</div>'
      }
    </div>

    <!-- Tags -->
    <div class="ghl-wf-section">
      <div class="ghl-wf-section-title">
        Tags
        <span class="ghl-wf-badge">${analysis.tags.length}</span>
      </div>
      ${
        analysis.tags.length > 0
          ? analysis.tags
              .map(
                (tag) => `<span class="ghl-wf-tag">${escapeHtml(tag)}</span>`
              )
              .join("")
          : '<div class="ghl-wf-empty">No tags found</div>'
      }
    </div>

    <!-- Messages -->
    <div class="ghl-wf-section">
      <div class="ghl-wf-section-title">Messages</div>

      ${
        analysis.messages.sms.length > 0
          ? `
        <div style="margin-bottom: 16px;">
          <div style="font-weight: 600; font-size: 13px; margin-bottom: 8px;">SMS Messages (${
            analysis.messages.sms.length
          })</div>
          ${analysis.messages.sms
            .map(
              (msg) => `
            <div class="ghl-wf-list-item">
              <div class="ghl-wf-list-item-title">${escapeHtml(msg.name)}</div>
              <div class="ghl-wf-list-item-detail" style="white-space: pre-wrap;">${escapeHtml(msg.message)}</div>
            </div>
          `
            )
            .join("")}
        </div>
      `
          : ""
      }

      ${
        analysis.messages.email.length > 0
          ? `
        <div style="margin-bottom: 16px;">
          <div style="font-weight: 600; font-size: 13px; margin-bottom: 8px;">Email Messages (${
            analysis.messages.email.length
          })</div>
          ${analysis.messages.email
            .map(
              (msg) => `
            <div class="ghl-wf-list-item">
              <div class="ghl-wf-list-item-title">${escapeHtml(msg.name)}</div>
              <div class="ghl-wf-list-item-detail">Subject: ${escapeHtml(
                msg.subject
              )}</div>
            </div>
          `
            )
            .join("")}
        </div>
      `
          : ""
      }

      ${
        analysis.messages.sms.length === 0 &&
        analysis.messages.email.length === 0
          ? '<div class="ghl-wf-empty">No messages found</div>'
          : ""
      }
    </div>

    <!-- Webhook Fields -->
    ${
      analysis.webhookFields.length > 0
        ? `
      <div class="ghl-wf-section">
        <div class="ghl-wf-section-title">
          Webhook Fields
          <span class="ghl-wf-badge">${analysis.webhookFields.length}</span>
        </div>
        ${analysis.webhookFields
          .map(
            (field) => `<span class="ghl-wf-tag">${escapeHtml(field)}</span>`
          )
          .join("")}
      </div>
    `
        : ""
    }

    <!-- Conditions -->
    ${
      analysis.conditions.length > 0
        ? `
      <div class="ghl-wf-section">
        <div class="ghl-wf-section-title">
          Conditions
          <span class="ghl-wf-badge">${analysis.conditions.length}</span>
        </div>
        ${analysis.conditions
          .slice(0, 5)
          .map(
            (cond) => `
          <div class="ghl-wf-list-item">
            <div class="ghl-wf-list-item-title">${escapeHtml(cond.name)}</div>
            <div class="ghl-wf-list-item-detail">
              Parent: ${escapeHtml(cond.parentAction)} |
              Condition: ${escapeHtml(cond.condition)} |
              Primary: ${cond.isPrimary ? "Yes" : "No"}
            </div>
          </div>
        `
          )
          .join("")}
        ${
          analysis.conditions.length > 5
            ? '<div class="ghl-wf-empty">...and ' +
              (analysis.conditions.length - 5) +
              " more</div>"
            : ""
        }
      </div>
    `
        : ""
    }

    <!-- Contact Actions -->
    ${
      analysis.contactActions.create.length > 0 ||
      analysis.contactActions.update.length > 0 ||
      analysis.contactActions.addTag.length > 0 ||
      analysis.contactActions.removeTag.length > 0
        ? `
      <div class="ghl-wf-section">
        <div class="ghl-wf-section-title">Contact Actions</div>

        ${
          analysis.contactActions.create.length > 0
            ? `
          <div style="margin-bottom: 12px;">
            <div style="font-weight: 600; font-size: 13px; margin-bottom: 8px;">Create Contact (${
              analysis.contactActions.create.length
            })</div>
            ${analysis.contactActions.create
              .map(
                (action) => `
              <div class="ghl-wf-list-item">
                <div class="ghl-wf-list-item-title">${escapeHtml(
                  action.name
                )}</div>
              </div>
            `
              )
              .join("")}
          </div>
        `
            : ""
        }

        ${
          analysis.contactActions.update.length > 0
            ? `
          <div style="margin-bottom: 12px;">
            <div style="font-weight: 600; font-size: 13px; margin-bottom: 8px;">Update Contact (${
              analysis.contactActions.update.length
            })</div>
            ${analysis.contactActions.update
              .map(
                (action) => `
              <div class="ghl-wf-list-item">
                <div class="ghl-wf-list-item-title">${escapeHtml(
                  action.name
                )}</div>
              </div>
            `
              )
              .join("")}
          </div>
        `
            : ""
        }

        ${
          analysis.contactActions.addTag.length > 0
            ? `
          <div style="margin-bottom: 12px;">
            <div style="font-weight: 600; font-size: 13px; margin-bottom: 8px;">Add Tags (${
              analysis.contactActions.addTag.length
            })</div>
            ${analysis.contactActions.addTag
              .map(
                (action) => `
              <div class="ghl-wf-list-item">
                <div class="ghl-wf-list-item-title">${escapeHtml(
                  action.name
                )}</div>
                <div class="ghl-wf-list-item-detail">Tags: ${action.tags
                  .map((t) => escapeHtml(t))
                  .join(", ")}</div>
              </div>
            `
              )
              .join("")}
          </div>
        `
            : ""
        }

        ${
          analysis.contactActions.removeTag.length > 0
            ? `
          <div style="margin-bottom: 12px;">
            <div style="font-weight: 600; font-size: 13px; margin-bottom: 8px;">Remove Tags (${
              analysis.contactActions.removeTag.length
            })</div>
            ${analysis.contactActions.removeTag
              .map(
                (action) => `
              <div class="ghl-wf-list-item">
                <div class="ghl-wf-list-item-title">${escapeHtml(
                  action.name
                )}</div>
                <div class="ghl-wf-list-item-detail">Tags: ${action.tags
                  .map((t) => escapeHtml(t))
                  .join(", ")}</div>
              </div>
            `
              )
              .join("")}
          </div>
        `
            : ""
        }
      </div>
    `
        : ""
    }

    <!-- AI Actions -->
    ${
      analysis.aiActions.length > 0
        ? `
      <div class="ghl-wf-section">
        <div class="ghl-wf-section-title">
          AI Actions
          <span class="ghl-wf-badge">${analysis.aiActions.length}</span>
        </div>
        ${analysis.aiActions
          .map(
            (ai) => `
          <div class="ghl-wf-list-item">
            <div class="ghl-wf-list-item-title">${escapeHtml(ai.name)}</div>
            ${
              ai.prompt
                ? `<div class="ghl-wf-list-item-detail" style="white-space: pre-wrap;">Prompt: ${escapeHtml(ai.prompt)}</div>`
                : ""
            }
          </div>
        `
          )
          .join("")}
      </div>
    `
        : ""
    }

    <!-- API Calls & Webhooks -->
    ${
      analysis.apiCalls.length > 0 || analysis.webhooks.length > 0
        ? `
      <div class="ghl-wf-section">
        <div class="ghl-wf-section-title">API & Webhooks</div>

        ${
          analysis.apiCalls.length > 0
            ? `
          <div style="margin-bottom: 12px;">
            <div style="font-weight: 600; font-size: 13px; margin-bottom: 8px;">API Calls (${
              analysis.apiCalls.length
            })</div>
            ${analysis.apiCalls
              .map(
                (api) => `
              <div class="ghl-wf-list-item">
                <div class="ghl-wf-list-item-title">${escapeHtml(
                  api.name
                )}</div>
                <div class="ghl-wf-list-item-detail">${escapeHtml(api.method)} ${escapeHtml(
                  api.url || "N/A"
                )}</div>
              </div>
            `
              )
              .join("")}
          </div>
        `
            : ""
        }

        ${
          analysis.webhooks.length > 0
            ? `
          <div style="margin-bottom: 12px;">
            <div style="font-weight: 600; font-size: 13px; margin-bottom: 8px;">Webhooks (${
              analysis.webhooks.length
            })</div>
            ${analysis.webhooks
              .map(
                (webhook) => `
              <div class="ghl-wf-list-item">
                <div class="ghl-wf-list-item-title">${escapeHtml(
                  webhook.name
                )}</div>
                <div class="ghl-wf-list-item-detail">${
                  escapeHtml(webhook.method)
                } ${escapeHtml(webhook.url || "N/A")}</div>
              </div>
            `
              )
              .join("")}
          </div>
        `
            : ""
        }
      </div>
    `
        : ""
    }
  `;

  contentDiv.innerHTML = html;
}

// Utility functions
function escapeHtml(text) {
  if (!text) return "";
  const div = document.createElement("div");
  div.textContent = text;
  return div.innerHTML;
}

function formatDate(dateString) {
  if (!dateString) return "N/A";
  const date = new Date(dateString);
  return date.toLocaleDateString() + " " + date.toLocaleTimeString();
}

// ============================================================================
// WORKFLOW EXPORT FUNCTIONALITY
// ============================================================================

/**
 * Export all workflows in the current location to CSV
 */
function notifyExport(event) {
  // The popup may have closed while the file is being prepared.
  chrome.runtime.sendMessage(event).catch(() => {});
}

async function exportAllWorkflows(expectedLocation, includeAI) {
  GHLLog.debug("[Workflow Export] Starting export process...");

  try {
    const {locationId} = GHLCommands.context(window.location.href);
    if (!locationId || locationId !== expectedLocation) throw new Error("Reopen the extension in the location you want to export.");
    const stillCurrent = () => GHLCommands.context(window.location.href).locationId === locationId;

    GHLLog.debug("[Workflow Export] Location ID:", locationId);

    // Send progress update
    notifyExport({
      action: "exportProgress",
      message: "Fetching workflow list...",
      progress: 5,
    });

    // Wait for Revex to be ready
    await window.ghlUtilsRevex.waitForReady();

    // Get all workflows for this location
    // Note: GHL API returns all workflows in one request (no pagination needed)
    const workflowsEndpoint = `/workflow/${locationId}`;
    GHLLog.debug("[Workflow Export] Fetching all workflows...");

    const workflowsResponse = await window.ghlUtilsRevex.get(workflowsEndpoint);
    const workflows = workflowsResponse.data?.workflows ?? workflowsResponse.data;

    // Never report an empty or partial file as a finished export.
    if (!Array.isArray(workflows)) {
      throw new Error("HighLevel returned an unexpected workflow list. Nothing was exported.");
    }
    if (workflows.length === 0) {
      throw new Error("No workflows found in this location");
    }

    GHLLog.debug(`[Workflow Export] Found ${workflows.length} workflows`);

    // Send progress update
    notifyExport({
      action: "exportProgress",
      message: `Found ${workflows.length} workflows. Fetching details...`,
      progress: 10,
    });

    // Fetch and analyze each workflow
    const allAnalysisResults = [];
    const totalWorkflows = workflows.length;

    for (let i = 0; i < workflows.length; i++) {
      if (!stillCurrent()) throw new Error("Export stopped because the active location changed.");
      const workflow = workflows[i];
      const workflowId = workflow._id || workflow.id;
      const workflowName = workflow.name || "Unnamed Workflow";

      GHLLog.debug(
        `[Workflow Export] Processing workflow ${
          i + 1
        }/${totalWorkflows}: ${workflowName} (${workflowId})`
      );

      // Send progress update
      const progress = 10 + (i / totalWorkflows) * 80;
      notifyExport({
        action: "exportProgress",
        message: `Analyzing workflow ${
          i + 1
        }/${totalWorkflows}: ${workflowName}`,
        progress: Math.round(progress),
      });

      try {
        // Fetch full workflow data
        const workflowEndpoint = `/workflow/${locationId}/${workflowId}?includeScheduledPauseInfo=true`;
        const workflowResponse = await window.ghlUtilsRevex.get(
          workflowEndpoint
        );
        const workflowData = workflowResponse.data;
        if (!workflowData || typeof workflowData !== "object") {
          throw new Error("HighLevel returned no workflow details.");
        }
        if (workflowData.locationId && workflowData.locationId !== locationId) {
          throw new Error("Workflow belongs to another location.");
        }

        // Analyze the workflow
        const analysis = window.analyzeGHLWorkflowComplete(workflowData);

        if (includeAI) analysis.aiAnalysis = await analyzeWorkflowWithAI(workflowData, stillCurrent);
        allAnalysisResults.push(analysis);

        GHLLog.debug(
          `[Workflow Export] Completed workflow ${i + 1}/${totalWorkflows}`
        );

        // Wait 5 seconds before next workflow (except for last one)
        if (i < workflows.length - 1) {
          GHLLog.debug(
            "[Workflow Export] Waiting 5 seconds before next workflow..."
          );
          await sleep(5000);
        }
      } catch (error) {
        console.error(
          `[Workflow Export] Error fetching workflow ${workflowId}:`,
          error
        );
        // Continue with next workflow even if this one fails
        allAnalysisResults.push({
          workflowName: workflowName,
          workflowId: workflowId,
          error: error.message,
        });
      }
    }

    GHLLog.debug("[Workflow Export] All workflows processed. Generating CSV...");

    // Send progress update
    notifyExport({
      action: "exportProgress",
      message: "Generating CSV file...",
      progress: 95,
    });

    if (!stillCurrent()) throw new Error("Export stopped because the active location changed.");
    const failed = allAnalysisResults.filter((result) => result.error).length;
    if (failed === totalWorkflows) {
      throw new Error("No workflow details could be loaded. Nothing was exported.");
    }
    // Convert to CSV
    const csv = convertAnalysisToCSV(allAnalysisResults);

    // Download CSV
    const timestamp = new Date()
      .toISOString()
      .replace(/[:.]/g, "-")
      .slice(0, 19);
    const filename = `GHL_Workflows_Export_${timestamp}.csv`;
    downloadCSV(csv, filename);

    GHLLog.debug("[Workflow Export] Export complete!");

    // Send completion message
    notifyExport({
      action: "exportComplete",
      message: "Export completed successfully!",
      progress: 100,
    });
    return {failed, total: totalWorkflows};
  } catch (error) {
    console.error("[Workflow Export] Export failed:", error);
    notifyExport({
      action: "exportError",
      error: error.message,
    });
    throw error;
  }
}

/**
 * Sleep utility function
 */
function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// Conditions and waits can hold nested settings. Keep them readable in a cell.
function cellText(value) {
  if (value === null || value === undefined) return "";
  return typeof value === "object" ? JSON.stringify(value) : String(value);
}

function describeStep(name, ...details) {
  return `${cellText(name)}: ${details.map(cellText).filter(Boolean).join(" ")}`;
}

/**
 * Convert workflow analysis results to CSV format
 */
function convertAnalysisToCSV(analysisResults) {
  if (!analysisResults || analysisResults.length === 0) {
    return "";
  }

  // Define CSV headers - comprehensive data extraction
  const headers = [
    "Workflow Name",
    "Workflow ID",
    "Status",
    "Version",
    "Created At",
    "Updated At",
    "Location ID",
    "AI Flow Explanation",
    "AI Potential Concerns",
    "Total Actions",
    "Action Types",
    "All Tags",
    "Tags Added (Add Tag Actions)",
    "Tags Removed (Remove Tag Actions)",
    "SMS Message Count",
    "SMS Message Content",
    "Email Message Count",
    "Email Message Subjects",
    "Email Message Content",
    "Manual SMS Count",
    "Manual Email Count",
    "Voicemail Count",
    "Notification Count",
    "Notification Content",
    "Condition Count",
    "Condition Details",
    "Wait/Delay Count",
    "Wait/Delay Details",
    "Opportunity Count",
    "Opportunity Details",
    "Task Count",
    "Task Details",
    "Appointment Count",
    "Note Count",
    "Pipeline/Stage Changes",
    "Custom Field Updates",
    "Webhook Count",
    "Webhook URLs",
    "API Call Count",
    "API Call URLs",
    "AI Action Count",
    "AI Action Details",
    "Integration Count",
    "Campaign Count",
    "Allow Multiple",
    "Timezone",
    "Stop On Response",
    "Error",
    "Raw JSON Data",
  ];

  // Build CSV rows
  const rows = [headers];

  for (const analysis of analysisResults) {
    // Extract action types
    const actionTypes = (analysis.actions || [])
      .map((a) => a.type)
      .filter((v, i, a) => a.indexOf(v) === i) // unique
      .join("; ");

    // Extract tags
    const allTags = (analysis.tags || []).join("; ");
    const tagsAdded = (analysis.contactActions?.addTag || [])
      .map((t) => (t.tags ? t.tags.join(", ") : ""))
      .filter((t) => t)
      .join("; ");
    const tagsRemoved = (analysis.contactActions?.removeTag || [])
      .map((t) => (t.tags ? t.tags.join(", ") : ""))
      .filter((t) => t)
      .join("; ");

    // Extract SMS messages
    const smsMessages = analysis.messages?.sms || [];
    const smsContent = smsMessages.map((msg) => msg.message || "").join(" | ");

    // Extract Email messages
    const emailMessages = analysis.messages?.email || [];
    const emailSubjects = emailMessages
      .map((msg) => msg.subject || "")
      .join(" | ");
    const emailContent = emailMessages
      .map((msg) => (msg.body || "").substring(0, 200)) // Limit email body length
      .join(" | ");

    // Extract Notifications
    const notifications = analysis.notifications || [];
    const notificationContent = notifications
      .map((n) => n.message || n.text || "")
      .join(" | ");

    // Extract Conditions
    const conditions = analysis.conditions || [];
    const conditionDetails = conditions
      .map(
        (c) => describeStep(c.name || c.parentAction, c.condition, c.conditionType && `(${cellText(c.conditionType)})`, c.description)
      )
      .join(" | ");

    // Extract Waits/Delays
    const waits = analysis.waits || [];
    const delays = analysis.delays || [];
    const allWaits = [...waits, ...delays];
    const waitDetails = allWaits
      .map((w) => describeStep(w.name, w.waitType, w.amount, w.unit, w.condition, w.timeout && `timeout ${cellText(w.timeout)}`))
      .join(" | ");

    // Extract Opportunities
    const opportunities = analysis.opportunities || [];
    const opportunityDetails = opportunities
      .map((o) => `${o.name}: ${o.title || ""} (${o.status || ""})`)
      .join(" | ");

    // Extract Tasks
    const tasks = analysis.tasks || [];
    const taskDetails = tasks
      .map((t) => `${t.name}: ${t.title || ""}`)
      .join(" | ");

    // Extract Pipeline changes
    const pipelines = analysis.pipelines || [];
    const pipelineDetails = pipelines
      .map((p) => `${cellText(p.usedIn)}: ${cellText(p.pipelineId)} -> ${cellText(p.stageId) || "(no stage)"}`)
      .join(" | ");

    // Extract Custom Field Updates
    const customFieldUpdates = analysis.contactActions?.updateCustomField || [];
    const customFieldDetails = customFieldUpdates
      .map((cf) => `${cf.field}: ${cf.value || ""}`)
      .join(" | ");

    // Extract Webhooks
    const webhooks = analysis.webhooks || [];
    const webhookUrls = webhooks
      .map((w) => w.url || w.webhookUrl || "")
      .filter((u) => u)
      .join(" | ");

    // Extract API Calls
    const apiCalls = analysis.apiCalls || [];
    const apiUrls = apiCalls
      .map((a) => `${a.method || "GET"} ${a.url || ""}`)
      .filter((u) => u.trim() !== "GET")
      .join(" | ");

    // Extract AI Actions
    const aiActions = analysis.aiActions || [];
    const aiDetails = aiActions
      .map((ai) => `${ai.name}: ${ai.prompt || ""}`.substring(0, 100))
      .join(" | ");

    // Stringify the entire analysis object for raw data column
    let rawJsonData = "";
    try {
      rawJsonData = JSON.stringify(analysis);
    } catch (e) {
      rawJsonData = "Error serializing data: " + e.message;
    }

    const row = [
      escapeCSV(analysis.workflowName || ""),
      escapeCSV(analysis.workflowId || ""),
      escapeCSV(analysis.status || ""),
      escapeCSV(analysis.version || ""),
      escapeCSV(analysis.createdAt || ""),
      escapeCSV(analysis.updatedAt || ""),
      escapeCSV(analysis.locationId || ""),
      escapeCSV(analysis.aiAnalysis?.flowExplanation || ""),
      escapeCSV(analysis.aiAnalysis?.concerns || ""),
      (analysis.actions || []).length,
      escapeCSV(actionTypes),
      escapeCSV(allTags),
      escapeCSV(tagsAdded),
      escapeCSV(tagsRemoved),
      smsMessages.length,
      escapeCSV(smsContent),
      emailMessages.length,
      escapeCSV(emailSubjects),
      escapeCSV(emailContent),
      (analysis.messages?.manualSMS || []).length,
      (analysis.messages?.manualEmail || []).length,
      (analysis.messages?.voicemail || []).length,
      notifications.length,
      escapeCSV(notificationContent),
      conditions.length,
      escapeCSV(conditionDetails),
      allWaits.length,
      escapeCSV(waitDetails),
      opportunities.length,
      escapeCSV(opportunityDetails),
      tasks.length,
      escapeCSV(taskDetails),
      (analysis.appointments || []).length,
      (analysis.notes || []).length,
      escapeCSV(pipelineDetails),
      escapeCSV(customFieldDetails),
      webhooks.length,
      escapeCSV(webhookUrls),
      apiCalls.length,
      escapeCSV(apiUrls),
      aiActions.length,
      escapeCSV(aiDetails),
      (analysis.integrations || []).length,
      (analysis.campaigns || []).length,
      escapeCSV(analysis.settings?.allowMultiple?.toString() || ""),
      escapeCSV(analysis.settings?.timezone || ""),
      escapeCSV(analysis.settings?.stopOnResponse?.toString() || ""),
      escapeCSV(analysis.error || ""),
      escapeCSV(rawJsonData),
    ];

    rows.push(row);
  }

  // Convert to CSV string
  return rows.map((row) => row.join(",")).join("\n");
}

/**
 * Escape CSV field value
 */
function escapeCSV(value) {
  if (value === null || value === undefined) {
    return "";
  }

  // Some importers trim control characters or fold full-width operators.
  // Normalize for detection only, preserving the original display text.
  let stringValue = String(value);
  if (/^[\s\p{Cc}\p{Cf}]*[=+@-]/u.test(stringValue.normalize("NFKC"))) {
    stringValue = "'" + stringValue;
  }

  // Quote delimiters and embedded line breaks before serializing the row.
  if (/[,"\r\n\t]/.test(stringValue)) {
    return '"' + stringValue.replace(/"/g, '""') + '"';
  }

  return stringValue;
}

/**
 * Download CSV file
 */
function downloadCSV(csvContent, filename) {
  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
  const link = document.createElement("a");
  const url = URL.createObjectURL(blob);

  link.setAttribute("href", url);
  link.setAttribute("download", filename);
  link.style.visibility = "hidden";

  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);

  GHLLog.debug("[Workflow Export] CSV file downloaded:", filename);
}

// ============================================================================
// AI ANALYSIS FUNCTIONALITY
// ============================================================================

/**
 * Analyze workflow using OpenAI API
 * @param {Object} workflowData - The raw workflow data from API
 * @returns {Promise<Object>} - Object containing flowExplanation and concerns
 */
async function analyzeWorkflowWithAI(workflowData, stillCurrent) {
  GHLLog.debug("[AI Analysis] Starting AI analysis for:", workflowData.name);

  try {
    // Get OpenAI API key and AI analysis setting from storage
    const result = await GHLSettings.get([
      "openaiApiKey",
      "aiAnalysisEnabled",
      "aiConsentVersion",
    ]);
    const apiKey = result.openaiApiKey;
    // Existing installations may have a key without explicit sharing consent.
    // Check at each export step so turning this off stops subsequent requests.
    if (!apiKey || result.aiAnalysisEnabled !== true || result.aiConsentVersion !== 1 || !stillCurrent()) {
      return null;
    }

    // Build the prompt with raw JSON
    const prompt = buildWorkflowAnalysisPrompt(workflowData);

    // Call OpenAI API
    GHLLog.debug("[AI Analysis] Calling OpenAI API...");
    const response = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      credentials: "omit",
      redirect: "error",
      signal: AbortSignal.timeout(45000),
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: "gpt-4.1-2025-04-14",
        messages: [
          {
            role: "system",
            content: `You are an expert GoHighLevel (GHL) workflow analyst with deep knowledge of marketing automation, CRM workflows, and sales processes. GoHighLevel is an all-in-one sales and marketing platform used by agencies and businesses to automate customer journeys, manage leads, send communications (SMS, email, voicemail), create opportunities, schedule appointments, and track conversions.

Your expertise includes:
- Understanding GHL workflow actions, triggers, and conditions
- Identifying automation best practices and anti-patterns
- Recognizing compliance risks (TCPA, GDPR, CAN-SPAM)
- Evaluating user experience and engagement strategies
- Spotting logic errors, performance issues, and missing error handling

Analyze workflows and provide clear, actionable insights that help users improve their automation.`,
          },
          {
            role: "user",
            content: prompt,
          },
        ],
        temperature: 0.7,
        max_tokens: 2000,
      }),
    });

    if (!response.ok) {
      throw new Error(`OpenAI request failed (${response.status}). Check the key and API quota.`);
    }

    const data = await response.json();
    const aiResponse = data.choices[0]?.message?.content || "";

    GHLLog.debug("[AI Analysis] AI analysis complete");

    // Parse the response to extract flow explanation and concerns
    const parsed = parseAIResponse(aiResponse);
    return parsed;
  } catch (error) {
    console.error("[AI Analysis] Error:", error);
    return {
      flowExplanation: "Error generating AI analysis",
      concerns: error.message,
    };
  }
}

/**
 * Build the prompt for AI analysis using raw workflow JSON
 */
function buildWorkflowAnalysisPrompt(workflowData) {
  // Stringify the entire workflow JSON
  const workflowJson = JSON.stringify(workflowData, null, 2);

  const prompt = `Analyze this GoHighLevel workflow JSON data and provide insights.

Here is the complete workflow data:

\`\`\`json
${workflowJson}
\`\`\`

Please analyze this workflow and provide:

1. **FLOW EXPLANATION** (2-3 sentences): Explain what this workflow does in simple terms, describing the journey a contact goes through from start to finish. Focus on the triggers, actions, conditions, and the overall purpose.

2. **POTENTIAL CONCERNS** (bullet points): Identify any potential issues, risks, or areas for improvement:
   - **Logic issues:** Missing conditions, infinite loops, dead ends, unclear branching logic
   - **User experience concerns:** Too many/few messages, poor timing, lack of engagement, confusing journey
   - **Compliance risks:** TCPA/SMS regulations, GDPR, CAN-SPAM, missing consent mechanisms
   - **Missing error handling:** No fallbacks for failed API calls, webhooks, or lookups
   - **Performance issues:** Heavy database queries, missing response handling, potential bottlenecks
   - **Best practice violations:** Not using engagement tools, missing tags, poor organization

Focus on actionable insights that will help improve the workflow.

Format your response EXACTLY as:

FLOW EXPLANATION:
[Your 2-3 sentence explanation here]

POTENTIAL CONCERNS:
- **Category:** Description of concern
- **Category:** Description of concern
- **Category:** Description of concern`;

  return prompt;
}

/**
 * Parse AI response to extract flow explanation and concerns
 */
function parseAIResponse(aiResponse) {
  let flowExplanation = "";
  let concerns = "";

  // Split response by sections
  const lines = aiResponse.split("\n");
  let currentSection = null;

  for (const line of lines) {
    const trimmed = line.trim();

    if (trimmed.toUpperCase().includes("FLOW EXPLANATION")) {
      currentSection = "flow";
      continue;
    } else if (trimmed.toUpperCase().includes("POTENTIAL CONCERNS")) {
      currentSection = "concerns";
      continue;
    }

    if (currentSection === "flow" && trimmed) {
      flowExplanation += trimmed + " ";
    } else if (currentSection === "concerns" && trimmed) {
      concerns += trimmed + "\n";
    }
  }

  // Clean up
  flowExplanation = flowExplanation.trim();
  concerns = concerns.trim();

  // Fallback if parsing failed
  if (!flowExplanation && !concerns) {
    const parts = aiResponse.split(/POTENTIAL CONCERNS:|CONCERNS:/i);
    flowExplanation =
      parts[0]?.replace(/FLOW EXPLANATION:/i, "").trim() ||
      aiResponse.substring(0, 300);
    concerns = parts[1]?.trim() || "No specific concerns identified";
  }

  return {
    flowExplanation: flowExplanation || "No explanation generated",
    concerns: concerns || "No concerns identified",
  };
}
