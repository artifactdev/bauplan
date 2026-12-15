# Features

Visible areas appear in the left navigation in the account's chosen order. On mobile, the bottom bar offers the first four visible areas and a **More** menu for the remaining areas and Settings. The shared top bar provides account controls, a project switcher, and connection status only when offline or changes await synchronization. Appearance is configured only in personal Settings. All approved users can access and collaborate on every project; each project's workspace data is kept separate.

## Installable app & offline use

Bauplan can be installed from a supported browser and used offline after signing in and opening the workspace on that device. Workspace edits are saved locally and synchronized when online; document uploads are queued. Conflicting server edits require a manual choice, and sign-out explicitly warns before discarding pending work. See [offline use](offline.md) for setup and limitations.

## Sign-in

The responsive sign-in page uses the installed app's icon, a desktop interior photograph, and a compact mobile form. Password-manager autofill and optional OIDC sign-in remain available. The decorative photograph is hosted locally, so opening the page does not contact an external image service. Photo: [Spacejoy on Unsplash](https://unsplash.com/photos/RqO6kwm4tZY), used under the [Unsplash License](https://unsplash.com/license).

## Backups

Admins can export and restore a complete database-and-documents backup from Settings. A backup can also be imported during initial setup. Restoring replaces existing data and invalidates sessions; see [backups and restore](backups.md).

## Overview (dashboard)

- Metrics: total budget, expected costs, remaining budget, already paid.
- Paid and open expense totals, upcoming events and tasks.
- Quick actions: upload a document (also via camera), create a task or cost item.
- On the very first visit without a project: create a project (name, address, initial bank budget, time period).
- Edit the shared project's name, address, initial bank budget, and dates from the sidebar project card or the account menu (also on mobile). The Budget page opens the same editor. The overall budget is calculated from this initial amount plus additional funding.

## Budget

- **Additional funding:** separately record received money from family or grants, with source, amount, date, and optional notes. The total budget includes these receipts without changing the initial bank budget or the bank loan. Multiple receipts per source, editing, and deletion are supported. Source cards show received funds, assigned expenses, and the remaining amount. Select the corresponding payment source when recording an expense; expenses are deducted once, not again when recording income. See [budget logic](budget.md).
- **Transfers between accounts:** move money between two payment sources, for example from the bank budget to a joint account, without creating an expense. The target does not have to deduct from the budget. The total budget stays unchanged; the target source counts the amount as transferred in and the source as transferred out. A transfer out of the credit source counts as an actual loan drawdown from its date, so interest accrues pro rata from that day even before the money is spent. The transfer date can be changed retroactively to correct the interest calculation. See [budget logic](budget.md).
- **Trades** (e.g. roofing, electrical) with their own budget and color.
- **Cost items** per trade with planned amounts.
- Per item and trade: planned, committed, expected, paid, variance. Details in [budget.md](budget.md).

- **Payment sources** (e.g. Bank, Private, managed in Settings): each source decides whether its expenses are deducted from the total budget; the expenses page filters and totals by source.

## Quotes

- **View document** opens the integrated document viewer in both card and table views, including all-page PDF rendering and full-screen viewing, without opening a new tab. The viewer still offers an explicit action to open the original file.
- Status: **Requested** → **Received** → **Accepted** / **Rejected**.
- "Record request": company/contact, work, request date — without an amount. Shows "requested N days ago" and a count of open requests.
- "Quote received" opens the request to add amount and quote date (never prefilled).
- Card view grouped by cost item or trade; highlights the **cheapest** quote and shows the difference for others. Requests are excluded from comparison.
- Table view with **sortable columns**.
- Filters: free text, status, trade, contact; "Reset".
- Linkable to a contact, trade, cost item, and document.

## Expenses

All invoices and receipts, including contractor invoices, partial invoices, hardware store purchases, and fees, are recorded here. There is no separate invoice workflow.

- **Create expense** opens one form, with or without a receipt. Optionally select an existing document or expand **Add document** to upload, photograph, or scan a receipt; recognized values prefill the editable fields. The same document options are available when editing an expense. No separate manual/upload workflow or assignment step is needed on this page. Use the pencil or click the description to edit an existing expense; all fields, including category, payment and bank status, and assignments, remain editable.
- Payment status (**open** or **paid**) is independent of bank status (**not specified**, **to submit**, **submitted**, **approved / paid out**, or **rejected**). New expenses default to **to submit**. A submitted contractor invoice can therefore remain open, while a privately paid receipt can be submitted after payment.
- On **approved / paid out**, the expense becomes paid and moves to the payment source named **Bank**. On rejection, payment remains unchanged: an existing non-bank source is retained, otherwise choose a non-bank source. Create the required sources in Settings first.
- **Split** (row action) divides one expense into two when only part is paid out: enter the partial amount and its bank status. The new part copies the linked documents, contact, trade and cost item; the remainder retains its statuses and source. The total stays unchanged.
- An expense can link multiple documents, classified as invoice/receipt, proof of payment, or other. The primary receipt and all additional links remain in Documents; additional links can be removed without deleting the files.
- Filter by bank status, including **not yet submitted** and **completed**, then download all filtered expenses or select individual expenses and download their files as a ZIP. Every expense must have at least one invoice/receipt and every linked file must be available; otherwise the export is blocked and identifies the affected expenses. All linked files, including optional proof of payment, are included. The export is limited to 1,000 expenses, 10,000 files, and 100 MB of input files.
- After the ZIP is prepared, optionally mark its **to submit** expenses as **submitted**. Other statuses are unchanged. The ZIP is not sent to the bank; the status is a manual confirmation, not evidence that the bank received it. Concurrent changes prevent the status update rather than partially applying it.
- Optional invoice due date, planned/actual payment date, payment source, contact, and related quote. Choosing a quote prefills its company, contact, trade, and cost item, but never replaces the expense amount or dates. These assignments remain editable. Multiple expenses can reference the same quote for installments.
- Recognized invoices prefill the matched contact and due date and start as **open** when creating an expense; uploading a replacement document while editing preserves the current payment status. Review the extracted values before saving. Receipts retain the paid-by-default workflow.
- **Overdue** is derived from an open expense whose due date is before today. Both desktop and mobile show the due date and overdue status.
- Categories: contractor, hardware store, materials, tools, disposal, fees, transport, meals, other.
- Search and filter by payment status (including overdue), bank status, multiple categories (including uncategorized), trade, contact, quote, and payment source; sort by newest date, earliest due date, highest amount, or description. Status cards show workspace totals; the table/card footer shows the filtered sum.
- Only expenses linked to a valid cost item and a budget-deducting payment source (or no source) affect the project budget. Open expenses count toward incurred costs, but not paid totals. An accepted quote and its expenses are never added together for the same cost item.
- Existing invoices are migrated automatically to expenses at startup, preserving their amount, dates, payment state/source, and document/contact/cost-item links. The same conversion is applied when importing older backups.
- Existing open/paid expenses migrate to **to submit**. Former submitted/reimbursed/rejected expenses retain their previous paid accounting treatment and map to the corresponding bank state. Review legacy submitted invoices that were not actually paid and correct their payment status.

## Documents

- Search and category filters each occupy their own full-width row. The right-aligned view toggle sits on a separate row below the filters.

- Switch between the default responsive card view and a list using the right-aligned view control beside the filters, including on mobile. Cards show one column on narrow screens, two on medium desktops and three on wide screens, with document actions aligned at the bottom. Switching preserves search, category filters and Paperless selections. The last selected view is remembered in this browser across navigation and reloads; a saved list preference takes precedence over the default.

- **Optional Paperless-ngx integration:** administrators grant access per member (off by default); administrators always retain access. Includes personal archive search and reviewed imports, opt-in automatic Paperless → Bauplan imports by tag with source-ID/content duplicate prevention, manual multi-document archiving of Bauplan scans/uploads, source links, known-presence filters and manual status checks. Local files remain independent and shared with all project members; later changes and deletions do not synchronize. See [Paperless integration](paperless.md).
- Upload images and PDFs (up to 100 MB), also directly from the camera.
- **Document preview:** PDFs use a locally hosted PDF.js reader instead of the browser's embedded PDF plugin, including on iOS. Scroll through every page, zoom, fit to width, or expand the preview to fill the app viewport. This does not depend on the browser Fullscreen API. Nearby pages are rendered on demand, off-screen canvases are released, and rendering resolution is bounded to limit mobile memory usage. The original file remains available to open/download. Images can also be viewed full-screen. PDFs never leave the self-hosted app for viewing.
- **Scan document**: wherever documents or receipts are uploaded, scan paper with the camera or import photos. Bauplan detects the page edges, corrects perspective, and lets you adjust the four corners, rotate, and apply filters (color, grayscale, contrast, black & white). Scan up to 20 pages, reorder, retake, or remove them; the result is saved as one PDF through the normal upload. Processing runs entirely in the browser (OpenCV.js in a Web Worker); images are never sent to external services. The camera needs HTTPS (or localhost); image import works everywhere. Text recognition reads at most the first 10 pages.
- **Live scan assistance:** analysis reuses a low-resolution canvas and transfers disposable frames to the worker, with only one detection in flight. Supported browsers schedule analysis against fresh video frames; others use a paced fallback. Only analysis resolution/cadence adapts on slower devices, not the saved scan's resolution. Candidate ranking uses edge support and geometry, and the outline is smoothed and expires when observations become stale.
- **Automatic capture:** optional and off when opening the scanner. Enable the switch to photograph a fully visible, sufficiently large document after several consistent detections held for at least 1.2 seconds with adequate estimated detail. Movement, blur, weak edges, clipped pages, backgrounding, and old observations reset eligibility. The photo opens the existing crop/review step; nothing is automatically saved. The choice lasts for the current scanner session, including adding another page. Manual capture and image import remain available if detection fails. This is a browser-based heuristic, not Apple's native document scanner; feature support and actual camera performance must be checked on the target device.
- Categories, tags, description; assign to trade, task, or cost item.
- Tags are picked with a tag picker: chosen tags appear as removable chips, and the search lists tags already used in the same area (documents or collections) or creates a new one. Tags are not shared between documents and collections.
- Responsive document rows keep filenames readable, put related records on separate lines, and place actions in a dedicated lower toolbar on smaller screens. Desktop keeps actions beside the document details; touch targets remain at least 44 × 44 CSS pixels.
- The mobile document actions menu closes when selecting an action, clicking outside, or pressing Escape; cancelling the delete confirmation also leaves the menu closed.
- After upload: text recognition (self-hosting only) and an "Assign as" dialog (expense, quote, or just store). Recognized invoices are filed as expenses. See [ocr.md](ocr.md).

## Tasks

- **Prerequisites:** a task can require other tasks and calendar entries of type **Work**, with an optional waiting period of 0–36,500 whole calendar days per prerequisite. Only tasks own prerequisites; checklist entries and ordinary appointments/deadlines are not prerequisite sources. Cycles and cross-project links are rejected. Planned early starts, missing dates and unfinished preparations are shown separately without blocking date edits or automatically rescheduling work. Waiting periods apply to planned dates, not actual drying/completion times.
- Deleting a prerequisite task or Work entry explicitly lists the tasks that will lose that link. Confirmed removal is atomic and preserves their other prerequisites; changed links require fresh confirmation, including offline synchronization.

- Task details stay within the dynamic viewport height, including on mobile. Only the title stays fixed; notes, subtask lists and the Close/Edit actions scroll together to maximize the available content space.

- **Push notifications:** assigning a task to another approved user sends a notification with its current title to their opted-in devices after the server saves it, including offline sync. Open tasks remind the assignee; open quote/payment deadlines and timed calendar appointments remind all opted-in members, including the corresponding record title. Titles may be visible on the lock screen. Tapping opens the matching area (Tasks, Quotes, Expenses or Calendar) and its record. Device activation and a test button are in personal Settings. See [push setup and reminder rules](operations.md#push-notifications).

- Title, trade, phase, priority, status, optional start and due dates, notes. The due date cannot be before the start.
- **Subtasks:** use **Add subtask** on a task row to add entries directly, even when the checklist is empty or collapsed. Expanded lists and task details (including calendar task details) also support adding entries with Enter or **Add**, without opening the task editor. In the editor, the checklist appears last, after Notes, and also supports removing entries. Progress is shown independently of the parent task's status; completing the checklist does not automatically complete the task. Checklists are stored with the task and included in offline sync and backups.
  Checking a subtask records its own completion timestamp and local day, including offline.
  Editing a completed item preserves that day; reopening clears it. Existing checked items
  without a recorded date remain undated rather than being backdated.
- Task rows show a compact open/total subtask count that expands or collapses that task's directly checkable checklist. **Show subtasks** expands all checklists; turning it off collapses all and resets individual expansion choices. Neither action changes checklist completion. Unsaved subtask drafts survive collapse and changes of filter or grouping while the task page remains open.
- **Add subtask** temporarily opens a collapsed checklist. After successful creation, a confirmation toast appears and its previous individual/global expansion state is restored. Failed saves keep the checklist and draft open without showing a success message.
- Task groups use quiet, flat surfaces and divided rows. Each row has a completion rail and a content area. On mobile, the title uses the full content width; the lower toolbar keeps metadata on the left and groups the horizontal subtask count and Add action on the right. Long metadata wraps rather than pushing controls out of view. On desktop, those same actions sit beside the title, with metadata beneath. Rows omit status labels and dates; only high priority shows a red exclamation icon immediately after the title, with an accessible priority description. Medium and low priority have no icon. Late, incomplete tasks retain an **Overdue** marker. Full dates, status, and priority labels remain in details; overdue due dates are also explicitly marked there. Completion, title, subtask expansion, and Add retain 44-pixel touch targets; filters share available width instead of forcing horizontal overflow. Notes and linked documents appear as presence indicators; open task details for their full content.
- Tap the task title to view details, then choose **Edit** to change the task or **Delete** to remove it directly. Row edit/delete icons are no longer shown. Modal footers place **Cancel**/**Close** at the far left, followed immediately by **Delete** when available, with Save/Edit on the right. Actions wrap in that order on narrow screens. Task details and existing task editors offer deletion, including when reached from the calendar. Deletion requires confirmation and closes the details/editor only after it succeeds; failed deletion leaves it open for retry. Competing detail actions and subtask changes are disabled while deletion is pending. Deleting from the editor never saves its form draft. New-task forms do not offer Delete.
- Tasks with both dates appear on every day from start through due date in the calendar and as multi-day entries in iCal and the read-only CalDAV calendar. A start-only or due-only task appears on that single day; undated tasks do not appear in the calendar. Completed tasks remain excluded from calendar subscriptions. Overdue status and push deadline reminders still depend on the due date, not the start.

## Calendar

- **Construction timeline:** an additional **Bauablauf** view groups task ranges and **Work** entries by trade across 4 or 12 weeks, with Today/previous/next navigation in one-week steps, trade filtering, optional completed activities, a current-day marker and local horizontal scrolling. Hover or focus an activity to reveal its full title. Overlaps are visible but are not automatically conflicts. Select an activity's link button to highlight direct prerequisites/dependents and inspect warnings, even for sources outside the current range/filter. Undated tasks remain accessible below the timeline; single-ended tasks remain one-day markers, not invented durations.
- **Work completion:** Work entries can explicitly be marked completed in their editor/details. An elapsed planned end does not imply completion. These entries can directly precede tasks without duplicating them as tasks. A referenced Work entry cannot change to another event type until its prerequisite links are removed. Ordinary calendar appointments retain their behavior.

- Clicking an entry opens its original record in a modal without leaving the calendar: tasks open the task editor, offer decision deadlines open the quote editor, and appointments open the appointment editor. This works in both month and list views; saving updates the original record rather than creating a separate calendar copy.
- Existing appointments can also be deleted from their editor after confirmation, including when opened from the month view. The editor closes only after deletion succeeds.
- Event types: **Event**, **Deadline**, **Work**.
- Start date required; **start time, end date, end time optional**. Without an end date, an entry lasts one day.
- Multi-day entries use continuous horizontal bars across date columns in month/week views.
  Bars wrap at week boundaries, keep a consistent row within each week, and mark clipped
  continuations with open, dashed ends. On narrow calendars, the month uses per-day colored dots
  and overflow counts instead of squeezed event labels; tapping a day opens all its entries.
  Day view shows the current day number within the range.
  Timed multi-day entries are shown above the day/week hourly grid rather than repeated as
  full-height daily blocks; their original dates/times and editors remain unchanged.
- Optional date/time fields start as an "Add date/time" button and can be cleared with "×".
- Validation: end not before start.
- Day, week, month, year and agenda views, with Today/previous/next navigation, localized dates,
  colored entry types, and a year overview that opens individual days. Agenda is the mobile default;
  desktop starts in month view. The picker order is Agenda, Day, Week, Month, Year, Construction timeline.
  The month fits without horizontal scrolling. Day/week geometry follows the reference:
  96 px per hour, two clickable 48 px half-hour slots, a 72 px time gutter, and a separate
  header above the scrolling hourly grid. Day has an 800 px scroll viewport and week 736 px.
  Timed cards have a 4 px outer inset, single-line titles, and duration-dependent time labels
  (hidden at 25 minutes or less); short cards use reduced padding. Timelines initially open
  at midnight. A current-time line updates every minute, only on the current date.
  Week columns fit the available width rather than forcing a horizontally scrolling minimum.
  Below 640 px a warning recommends day view. From 768 px day view adds the reference's
  288 px sidebar, with a month navigator and currently running appointments.
  The toolbar keeps all six view icons in one row and labels the active view, with 32 px
  inactive controls and a 120 px active control (fitted down only on the smallest screens).
  Layouts respond
  to the calendar's actual available width, including beside the desktop sidebar. Year tiles
  use an auto-fitting grid. Compact month badges, stacked timed cards and wrapping agenda cards
  share source colors, focus states and full accessible labels.
  Crowded desktop month cells offer a button to open the full day. Day/week views separate all-day ranges
  from timed entries and place overlapping appointments in separate columns. Hour slots open the
  existing appointment editor with a prefilled date/time. These are presentation-only changes:
  no drag-and-drop, resizing, new storage, or alternate save path.
- Calendar navigation and view styling are inspired by
  [yassir-jeraidi/full-calendar](https://github.com/yassir-jeraidi/full-calendar) (MIT);
  Bauplan implements its own presentation adapter using existing components and data.
- Two-way CalDAV synchronization with Apple Calendar using the existing
  Bauplan email/password and a separate calendar address for each project. The existing project's
  `/api/caldav/` address remains unchanged. Single appointments are editable; tasks and quote
  deadlines appear in a separate read-only calendar. Recurring series are not supported. Previously generated iCal
  subscription links remain valid, but the legacy link-management panel is no longer shown
  in Settings: [calendar integration](calendar-feed.md).

## Construction diary

- Dated site reports capture the work completed, progress and issues. Entries can link to tasks,
  calendar events, trades, offers and paid expenses from the same project.
- Create and edit reports in a responsive modal with a scrollable body and persistent
  actions. The compact date field sits above a full-width report title, keeping the
  report heading distinct from its date. A labelled overflow menu keeps edit/delete actions out of the report content.
  Deleting a report or attachment always requires explicit confirmation. Failed deletion
  keeps the confirmation open for retry; cancelling does not change any data.
  Escape or the close button dismisses the editor; clicking the backdrop does not.
  Dismissal is blocked while saving or uploading, and focus returns to the opening action.
  Editing initially focuses the dialog heading, not the date input, so mobile date
  pickers and keyboards do not open automatically.
- New entries use two steps: save the report, then optionally attach photos and videos.
  The report remains saved if the media step is closed or skipped. Returning to the report
  saves changes to the same entry before continuing; existing entries expose report and media
  together in the same modal without a wizard.
- A sticky year/month rail stays beside the chronicle on desktop and phones. Tap or drag
  to another report month, or use arrow keys, Page Up/Down and Home/End. Its position follows
  scrolling. A date picker jumps to the nearest matching report (newer wins ties), preserving filters.
  Month-grouped report cards use the full content width without a second decorative
  timeline or indentation on the left; only the right-hand rail provides time navigation.
- Tapping a report title or its non-action card content opens the full text, weather, links
  and media in a detail dialog. The dialog uses nearly the full mobile viewport and scrolls
  its contents independently; edit and delete remain in the report's action menu.
- The chronicle initially renders 40 matching reports and progressively adds older batches
  near the bottom, with an explicit load button as an alternative. Distant jumps start a new
  visible range; a newer-reports button restores preceding batches. Search, filters and PDF
  exports always include all matching reports, not just the rendered range. This is staged
  rendering, not server-side pagination: the account-scoped workspace snapshot still loads in full.
- Completing a task now records its timestamp and local calendar day, including offline.
  New reports preselect tasks completed on the chosen date; all suggestions are optional.
  Changing the date refreshes automatic suggestions while preserving manually added links.
  Existing reports are not changed automatically. Reopening a task clears its completion
  date; completing it again records a new one. Older completions without a recorded date
  are deliberately not backdated. Each link category allows up to 100 selections. If
  daily suggestions exceed that limit, a visible notice asks you to reduce the selection
  before saving; suggestions are never silently discarded.
- Subtasks are grouped by their parent task in the diary picker; each subtask remains independently selectable, and searching for a parent shows its subtasks.
  New reports preselect subtasks completed on the report day even when their parent remains
  open. Undated legacy completions remain manually selectable. Existing reports gain these
  links only when explicitly selected or when adding daily suggestions. The parent task is
  not selected implicitly. Search, inherited trade filtering and PDF include linked subtasks.
  Removing a subtask or its parent removes the corresponding diary links, including offline.
- New reports also preselect offers whose **offer date** matches the report date and
  paid expenses whose explicit **payment date** matches. The offer date is labelled
  “Offer dated”, not inferred as receipt time. Undated payments and unpaid expenses are
  not suggested. Date changes preserve manual links; existing reports only add these
  suggestions when requested. Financial links open the corresponding offer/expense,
  and show supplier, date and amount. No receipt dates or payment dates are guessed.
- A compact, newest-first timeline groups reports by month. Search includes report text,
  linked tasks, events, trades,
  financial titles/suppliers and media
  filenames. Date-range and trade filters combine with the search; trade filtering also
  matches trades of linked tasks, events, offers or payments.
- Download the complete project diary as a chronological A4 PDF, regardless of active
  filters, or export only the filtered reports. The PDF has a cover, page numbers,
  searchable text, weather attribution, linked records and compressed photos. Videos are
  listed by filename, not embedded. Unavailable or undecodable photos are explicitly
  marked in the PDF and reported after export. Unsupported font characters cause an
  explicit error rather than silently changing the report. Generation happens locally
  in the browser using bundled fonts; no external PDF service is used.
- Attach photos and videos up to 1 GiB per file. Media is stored separately from documents,
  streamed from local storage, and video requests support byte ranges.
  Click a photo in a report or its editor to open the large image gallery. Previous/next
  controls, arrow keys and swiping navigate only that report's photos, starting at the clicked
  image; videos stay inline. Closing restores focus to the photo button. Pending local
  photos also work offline; previously uploaded originals still need a connection.
- The project settings allow an explicit address search to select and save weather coordinates.
  Reports can fetch daily forecast or archived weather for their date; without
  a configured location no weather request is made. Weather is saved as a snapshot in the report.
  Data comes from [Open-Meteo](https://open-meteo.com/) under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/);
  the free API is for non-commercial use and attribution is shown in the app.
- Entries and media can be queued offline. Pending entries synchronize before their media; browser
  storage quota can still limit large offline files. See [offline use](offline.md).

## Collections

Ideas and inspiration (flooring, tiles, lighting …): collection, title, link, images, notes, tags, room, trade, price, favorite; filterable.

- The collection is picked from existing collections; **New** adds one inline (collections are plain names on ideas, there is no separate table).
- An idea can have several images (camera or multi-select). They are stored as collection images (`idea_images`), not as documents, so they never appear in Documents. An older single document image in `ideas.document_id` is shown first.
- Clicking the image opens a gallery that you can swipe, page with arrow keys or the buttons, and that shows "image x of y".
- If an idea has a link but no uploaded image, an optional thum.io screenshot can be shown. This is disabled by default and can be toggled for the active project in Settings; enabled previews send the link URL to thum.io.
- Removing an image in the edit dialog deletes it; a linked legacy document is only unlinked and stays in Documents. Deleting an idea deletes its images.
- Tags use the same tag picker as documents, suggesting tags already used in collections.

## Analysis

The **Analysis** page (`/analyse`) evaluates the whole project in six sections, switchable with the tabs: **Overview**, **Budget**, **Expenses**, **Quotes**, **Tasks & schedule** and **Loan** (only when loan terms exist). Like every other page it can be hidden and reordered in Settings → Navigation; new installations and existing navigation preferences get it appended at the end.

- **Overview:** key figures (budget, expected cost from budget, paid, open, reimbursement rate, task progress), the budget split, automatically generated highlights (budget overrun, items above plan, overdue payments, rejected or pending reimbursements, expiring quotes, overdue tasks) and a data-quality check (expenses without cost item, receipt or payment source; cost items without plan; quotes without trade) that links to the affected page.
- **Budget:** plan → committed → invoiced → paid → expected against the total budget, expected cost by trade, plan vs. forecast per cost item with deviation, and cumulative spending over time against the budget.
- **Expenses:** spending per week/month/quarter stacked by category, trade, payment source or status; distribution by source and status; reimbursement funnel with rate (reimbursed ÷ decided); open expenses by due date; top vendors; the ten largest expenses.
- **Quotes:** cheapest/accepted/most expensive quote per cost item with the saving, quote status pipeline, quotes expiring within 30 days.
- **Tasks & schedule:** progress by phase, trade or assignee, a timeline of tasks, appointments and deadlines with a "today" marker, and the list of overdue tasks.
- **Loan:** amount drawn, monthly burden now and after the first installment, and per month the forecast split into interest, repayment and commitment fees with the actual costs to date, over a selectable horizon (from the Loan page's calculation; forecasts only include recorded drawdowns from bank expenses and transfers out of the credit source).

**Filters** apply to all sections: period (presets or free dates) based on expense, payment or due date, group by week/month/quarter, trade, cost item, category, payment source, status, contact, phase, assignee, and "only costs that count toward the budget". Budget figures (total, expected, plan vs. forecast) always cover the whole project; the date filter applies to expenses, quotes and tasks. The current section and non-default filters are kept in the URL, so a link reproduces the view.

**Ready-made analyses** (budget check, open payments, reimbursements, privately advanced, last 90 days, quarterly report, craftsmen costs, DIY & material, quote comparison, schedule, loan costs) are listed in the view selector; relative periods are always current, and presets without matching data (private source, loan) are hidden. Any of them can be saved as your own view.

**Saved views** store a name, section and filters per account (up to 20, one can be marked as default). They can be updated, renamed and deleted from the page.

Every chart has an equivalent **table** (toggle) and can be exported as **CSV** (semicolon-separated, UTF-8 with BOM, decimal comma in German) with the current filters applied.

## Contacts

- Person, company, trade, phone, email, website, address, notes; search and trade filter.
- Each card lists linked quotes with status; selectable in quote and expense forms.
- **Save to phone contacts** exports one contact as a UTF-8 vCard (`.vcf`), including person, company, phone, email, website, address, and notes. Open the file on Android or iPhone and confirm adding it in the device's contacts app; some browsers save it to Downloads first. No direct address-book access, automatic saving, or ongoing synchronization is involved. Export runs locally and also works with the cached workspace offline.

## Forms (throughout the app)

- Tasks and calendar entries (appointments, tasks, and quote deadlines) open a read-only detail dialog on normal clicks and task/appointment notification links. Details contain text rather than disabled inputs; **Edit** opens the existing editor. Explicit edit buttons and new-entry actions still open forms directly.
- **Scan receipt** above each create form: photo or file → fields are prefilled, the document is saved and linked. Cancelling the form afterwards (Cancel, Escape or clicking the background) asks whether to delete the uploaded document or keep it in Documents; the same applies to the assign step right after "Upload document" with recognition, and to closing while the upload is still running.
- **"+ New"** next to trade, cost item, and contact to create and select an entry directly.

## Settings

- **Password:** the Account card opens a password-change modal. Existing local accounts confirm their current password; OIDC-only accounts can set a local password. Cancelling clears the fields, successful changes close the modal, and errors keep the form open.
- **Navigation:** approved users can reorder or hide page links under Personal preferences, then save to their account. Drag the handles with a mouse or touch, use Space/arrow keys/Space on a focused handle (Escape cancels), or use the up/down buttons. Only handles initiate dragging so checkboxes and normal page scrolling remain usable. The sidebar follows this order; mobile shows the first four visible pages and puts the rest under More. Settings always stays available, even if all page links are hidden. Restore default layout resets the draft; Save applies it. Hidden links do not restrict page access. Preferences synchronize on reload, sign-in, and window focus.
- Accessible tabs separate personal preferences (appearance, account, language), project-specific calendar synchronization (CalDAV setup), active-project configuration (project details, payment sources, and the thum.io link-preview switch), admin-only user management, and admin-only administration (storage, backups, OIDC, OCR), in that order. Arrow keys switch tabs, the tab bar wraps on small screens, and switching tabs preserves unsaved form entries until leaving the page.
- Account and sign-out; storage mode display.
- **Language:** German or English, chosen during setup or in Settings; saved per browser.
- **Appearance:** Current, Blue, Green, or Violet palette, independently combined with Light, Dark, or System mode (default: Current + System). Personal Settings has palette previews and mode controls; there is no header mode switch. Changes save automatically per approved user account and synchronize on sign-in, reload, and window focus. System follows each device's own OS preference. The browser remembers the last appearance for the sign-in/setup screens; the signed-in account always takes precedence. Failed saves restore the previous choice and display an error.
- **Visual design and accessibility:** coordinated neutral light/charcoal dark surfaces, restrained accents, distinct control boundaries, and separate readable status colors. Settings groups personal, project, and administrative options. Theme controls retain keyboard focus while saves are serialized and rapid choices are coalesced; a failed save restores the latest confirmed preference. Visible focus outlines, reduced-motion support, forced-colors selection outlines, and labeled/patterned budget chart series support non-pointer and non-color-dependent use.
- Admins only: user management, OIDC sign-in, and shared OCR settings.
- **OCR:** local Tesseract.js recognition for German/English, admin-managed offline language models, embedded PDF text extraction, and local rendering/OCR for scanned pages. See [local OCR](ocr.md).
