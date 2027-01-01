// The check that a live log follows its end (check.js). Nothing on the local stack runs, so the browser answers for a run
// of the demo data as if it still ran: its page reads it as running, and reads its log from a stream that says what this
// check has it say.
import { consoleURL } from "./stack.js";

export const liveLogUser = "rosa";
const runPath = "/orchard/storefront/runs/24";
const apiURL = consoleURL + "/api/v1/orgs/orchard/repos/storefront/runs/24";
// More lines than the window is tall, so that the page scrolls.
const batchLineCount = 100;
const lineTimeoutMs = 30000;

const eventText = (name, data, id) => `event: ${name}\n${id ? `id: ${id}\n` : ""}data: ${JSON.stringify(data)}\n\n`;

// liveLogProblems opens the run's page in context, which is signed in as liveLogUser, and answers what is wrong with how
// its log grows: whoever is at its end stays there, and whoever scrolled up stays where they are. Each stream ends after
// one batch of lines, and the page opens the next by itself, which waits until the check is ready for its lines.
export async function liveLogProblems(context) {
  const page = await context.newPage();
  const problems = [];
  try {
    const { endedAt: _, ...run } = await (await context.request.get(apiURL)).json();
    run.state = "running";
    const { steps } = await (await context.request.get(apiURL + "/steps")).json();
    const { endedAt: __, ...step } = steps.find(({ name }) => name === "main"); // a script's container
    step.state = "running";
    const batches = Array.from({ length: 3 }, () => Promise.withResolvers());
    const lastLineOf = (batch) => `line ${(batch + 1) * batchLineCount} of a live log`;
    let streamCount = 0;
    await page.route(apiURL, (route) => route.fulfill({ json: run }));
    await page.route(apiURL + "/log-stream", async (route) => {
      const batch = streamCount++;
      if (batch >= batches.length) return; // open and silent, until the page closes
      await batches[batch].promise;
      const firstLine = batch * batchLineCount + 1;
      const lines = Array.from({ length: batchLineCount }, (_, i) => `line ${firstLine + i} of a live log`);
      const body = eventText("state", run) + eventText("steps", { steps: [step] })
        + eventText("lines", { container: step.name, fromLine: firstLine, lines, times: lines.map(() => step.startedAt) }, `${step.name}:${firstLine + batchLineCount - 1}`);
      await route.fulfill({ contentType: "text/event-stream", body });
    });
    // add has the log grow by a batch, and answers the row of its last line.
    const add = async (batch) => {
      batches[batch].resolve();
      const row = page.locator(".log-line").filter({ hasText: lastLineOf(batch) });
      await row.waitFor({ state: "attached", timeout: lineTimeoutMs });
      return row;
    };
    const isInWindow = (row) => row.evaluate((el) => el.getBoundingClientRect().top >= 0 && el.getBoundingClientRect().bottom <= innerHeight);
    const scrollTo = (top) => page.evaluate((top) => document.documentElement.scrollTo({ top, behavior: "instant" }), top);
    const scrollTop = () => page.evaluate(() => document.documentElement.scrollTop);

    await page.goto(consoleURL + runPath);
    await add(0);
    await scrollTo(Number.MAX_SAFE_INTEGER);
    if (await scrollTop() === 0) problems.push(`its page doesn't scroll with ${batchLineCount} lines`);
    if (!await isInWindow(await add(1))) problems.push("leaves a reader at its end behind as it grows");
    await scrollTo(0);
    await add(2);
    if (await scrollTop() !== 0) problems.push("takes a reader who scrolled up to its end as it grows");
  } catch (err) {
    problems.push(err.message);
  } finally {
    await page.close();
  }
  return problems;
}
