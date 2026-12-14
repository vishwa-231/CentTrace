# How centTrace analyses a Restriction bug

centTrace answers one question about a bug in **Restriction**. **Does the same failure still show up in the latest completed automated tests?** The verdict helps the team decide what to investigate next. Running **Analyse** reads existing evidence and leaves the CRM bug status unchanged.

## Run an analysis

1. In **Restriction**, find a bug assigned to you and select **Analyse**.
2. Select **Run Aalam analysis** to use the server's report service, or **Run with local AI** to use the AI tool connected to your computer through **AI Integrations**. Local AI is also asked to inspect the automation code on that computer and suggest a **Recommended action** when it returns a structured report.
3. Read the verdict, then check **Original failure** and **Report results** for the evidence. The row changes to **Analysed** when a result is ready. Select it to reopen the saved report. **Re-analyse** runs a fresh check with Local AI and keeps the previous report visible until a new one is ready.

For several bugs, select the rows, choose **Aalam** or **Local AI**, then select **Analyse selected**. Each bug gets its own report.

## What centTrace checks

1. **Find the original failure.** The CRM bug gives centTrace the **Unique ID** for the test case, the **Failure ID** used to look up similar failures, and the **Report Name** for the original run. The analysis checks what went wrong and which step it happened at.
2. **Find newer runs of the same test.** The usual report types are **Default**, **RB**, and **DB**, as labelled in the dialog. The analysis looks for the latest completed report of each type. Aalam can be configured to check a different set.
3. **Compare what happened in each run.** The analysis uses the test's result and its step-by-step record. If the test failed, it checks whether the failure happened before, at, or after the original step. A failure at the same step counts as a reproduction when the evidence shows it was the same issue. A run that gets past the original step may still fail later for another reason.
4. **Check for existing filings when the issue reproduces.** centTrace searches CRM's **Release Build Bugs** for other records containing both the current Failure ID and Unique ID. It shows links, statuses, and filing dates under **Active bugs** or **Other bugs**. A lookup error means the filings could not be verified.

## What the verdict means

| Verdict | What the evidence says | What to review next |
| --- | --- | --- |
| **Reproduced** | At least one latest report shows the same failure. | Open the matching report and review any existing CRM filings before deciding whether a new one is needed. |
| **Not reproduced** | Every report being checked shows that the test passed or got beyond the original failing step. | Check for any later failures. The verdict covers the original issue in the runs reviewed. |
| **Inconclusive** | No reviewed run confirms the same failure, and there is insufficient evidence to clear it across all reports. A report may be missing, or a test may have stopped before it reached the original step. | Review any evidence gaps or check again once the missing report is available. |

For Aalam, centTrace applies these rules to the report comparisons it receives. For Local AI, centTrace asks the AI to follow the same logic and displays the verdict it returns. If the Local AI response cannot be displayed as a structured report, the dialog shows it as **Unformatted CLI response**.

The verdict describes what the available runs show. The bug owner decides whether to continue debugging, follow up on an existing filing, or close the issue. If **Start debugging** is available in the dialog, selecting it starts centTrace's debugging timer and opens the CRM bug after any required confirmation.

## Example

Imagine an automated test originally failed when it tried to save a customer record.

| Latest report | What happened |
| --- | --- |
| **Default** | The test saved the record and passed. |
| **RB** | The test saved the record, then failed while sending the confirmation email. |
| **DB** | The test saved the record and passed. |

The original save failure is **Not reproduced**. The RB card still shows **Failed** because the test failed after saving. If the DB report were missing, the verdict would be **Inconclusive**. If DB showed the same save failure, the verdict would be **Reproduced**.

## How to read the report details

- **Original failure** gives a short description when available and shows the CRM identifiers for the issue and test case.
- **Report results** show the report name, the test result, and the failure position when available. **Case start time** is when that test case began inside the report. Links are shown when supplied.
- **Recommended action**, **Similar failure history**, and **Evidence gaps** can appear in a structured Local AI report when the AI returns those details.
- If you see **PI_Filed_via_Prediction** elsewhere in centTrace, it is a CRM-based category for a filed Product Issue. centTrace assigns that category using the CRM reporter. The **Restriction** analysis verdict is independent of that category.
