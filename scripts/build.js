#!/usr/bin/env node

import { execSync } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as common from './common.js';


export const SHARED_JS_FILES = [
    "fr-dsp.js", "fr-graph-core.js"
];

export const MINIFIED_JS_FILES = [
    "state.js", "compensation.js", "edit.js", "export-ui.js", "graph-overlay.js",
    "main.js", "popups.js", "tutorial.js", "about.js", "updater.js", "themes.js"
];

export const GRAPH_MINIFIED_JS_FILES = [
    "js/colors.js", "js/dsp.js", "js/ir-dsp.js", "js/peq.js", "js/state.js", "js/storage.js",
    "js/popups.js", "js/svg-preview.js", "js/graph.js", "js/export-ui.js", "js/math-ui.js",
    "js/measure-ui.js", "js/peq-ui.js", "js/about.js", "js/themes.js", "js/updater.js", "js/main.js"
];

export const GRAPH_MINIFIED_CSS_FILES = [
    "css/shared.css", "css/popup.css", "css/main.css"
];

export const GRAPH_DIST_DIRS = [
    "assets"
];

export const GRAPH_DIST_FILES = [
    "index.html", "favicon.svg", "service-worker.js", "usygraph.webmanifest"
];

export const MINIFIED_CSS_FILES = [
    "main.css", "popup.css", "tutorial.css", "shared.css"
];

export const DIST_DIRS = [
    "assets", "tesseract"
];

export const DIST_FILES = [
    "favicon.ico", "favicon.svg", "index.html", 
    "service-worker.js", "usytrace.webmanifest"
];

export function run(cmd, options = {}) {
    console.log(`> ${cmd}`);
    execSync(cmd, { stdio: "inherit", ...options });
}

export function debugString(debugMode) {
    return debugMode ? "debug" : "release";
}

export async function mkdir(dir) {
    try {
        await fs.mkdir(dir, { recursive: true });
    } catch {
        // ignore if exists
    }
}

export async function buildDist() {
    console.log("\nMoving Static Files\n");
    await Promise.all([
        ...DIST_DIRS.map(dir => fs.cp(common.joinWithSrc(dir), common.joinWithDist(dir), { recursive: true, force: true })),
        ...DIST_FILES.map(file => fs.cp(common.joinWithSrc(file), common.joinWithDist(file), { force: true }))
    ]);
}

export function buildCss(debugMode) {
    console.log(`\nMinifying ${debugString(debugMode)} CSS\n`);
    run(
        `node ${common.joinWithScriptsQuoted("minify-css.js")}${debugMode ? " --debug" : ""} ` +
        `--in-css ${MINIFIED_CSS_FILES.map(common.joinWithSrcQuoted).join(" ")} ` +
        `--out-css ${common.joinWithDistQuoted("main.min.css")}`
    );
}

export async function buildGraphDist() {
    console.log("\nMoving UsyGraph Static Files\n");
    await mkdir(common.DIST_GRAPH_DIR);
    await Promise.all([
        ...GRAPH_DIST_DIRS.map(dir => fs.cp(common.joinWithGraph(dir), common.joinWithDistGraph(dir), { recursive: true, force: true })),
        ...GRAPH_DIST_FILES.map(file => fs.cp(common.joinWithGraph(file), common.joinWithDistGraph(file), { force: true }))
    ]);
}

export async function buildGraphCss(debugMode) {
    console.log(`\nMinifying ${debugString(debugMode)} UsyGraph CSS\n`);
    await mkdir(common.joinWithDistGraph("css"));
    run(
        `node ${common.joinWithScriptsQuoted("minify-css.js")} --keep-vars${debugMode ? " --debug" : ""} ` +
        `--in-css ${GRAPH_MINIFIED_CSS_FILES.map(common.joinWithGraphQuoted).join(" ")} ` +
        `--out-css ${common.joinWithDistGraphQuoted("css/main.min.css")}`
    );
}

export async function buildGraphJs(debugMode) {
    console.log(`\nCompiling ${debugString(debugMode)} UsyGraph JS\n`);
    await mkdir(common.DIST_GRAPH_DIR);
    const jsInputs = [
        ...SHARED_JS_FILES.map(common.joinWithSharedQuoted),
        ...GRAPH_MINIFIED_JS_FILES.map(common.joinWithGraphQuoted)
    ];
    run(
        `npx -y google-closure-compiler ` +
        `--language_in=ECMASCRIPT_2020 --language_out=ECMASCRIPT_2020 ` +
        `--compilation_level ${debugMode ? "SIMPLE" : "ADVANCED"} ` +
        `--externs=${common.joinWithGraphQuoted("externs.js")} ` +
        `--js ${jsInputs.join(" ")} ` +
        `--js_output_file ${common.joinWithDistGraphQuoted("main.min.js")}`
    );
}

export async function buildGraph(debugMode = false) {
    await buildGraphDist();
    await buildGraphCss(debugMode);
    await buildGraphJs(debugMode);
}

export function buildJs(debugMode) {
    console.log(`\nCompiling ${debugString(debugMode)} JS\n`);
    const jsInputs = [
        ...SHARED_JS_FILES.map(common.joinWithSharedQuoted),
        ...MINIFIED_JS_FILES.map(common.joinWithSrcQuoted)
    ];
    run(
        `npx -y google-closure-compiler ` +
        `--language_in=ECMASCRIPT_2020 --language_out=ECMASCRIPT_2020 ` +
        `--compilation_level ${debugMode ? "SIMPLE" : "ADVANCED"} ` +
        // `--jscomp_error=reportUnknownTypes ` + // this is strict typing, throws lots of errors
        `--externs=${common.joinWithSrcQuoted("externs.js")} ` +
        `--js ${jsInputs.join(" ")} ` +
        `--js_output_file ${common.joinWithDistQuoted("main.min.js")}`
    );
}

export async function buildWasm(debugMode) {
    console.log(`\nCompiling ${debugString(debugMode)} wasm\n`);

    await mkdir(common.BUILD_DIR);

    const build_type = (debugMode) ? "Debug" : "Release";

    run(
        `emcmake cmake ` +
        `-DCMAKE_EXPORT_COMPILE_COMMANDS=OFF ` +
        `-DCMAKE_BUILD_TYPE=${build_type} ` +
        `${common.makeQuoted(common.__dirname)} ` +
        `-B ${common.makeQuoted(common.BUILD_DIR)}`
    );
    run(
        `cmake --build ` +
        `${common.makeQuoted(common.BUILD_DIR)} ` +
        `--config ${build_type}`
    );
}

const isDirectRun = process.argv[1] && (fileURLToPath(import.meta.url) === process.argv[1] || process.argv[1].endsWith('build.js'));

if (isDirectRun) {
    const args = process.argv.slice(2);

    let DEBUG_MODE = false;
    let COMPILE_ALL = true;
    let DO_WASM = false;
    let DO_JS = false;
    let DO_CSS = false;
    let DO_DIST = false;
    let DO_GRAPH = false;

    for (const arg of args) {
        if (arg === "--debug") {
            DEBUG_MODE = true;
        } else if (arg === "--js") {
            COMPILE_ALL = false;
            DO_JS = true;
        } else if (arg === "--css") {
            COMPILE_ALL = false;
            DO_CSS = true;
        } else if (arg === "--wasm") {
            COMPILE_ALL = false;
            DO_WASM = true;
        } else if (arg === "--dist") {
            COMPILE_ALL = false;
            DO_DIST = true;
        } else if (arg === "--graph") {
            COMPILE_ALL = false;
            DO_GRAPH = true;
        } else {
            console.warn("Unrecognised argument: ", arg);
        }
    }

    await (async () => {
        await mkdir(common.DIST_DIR);

        console.log("\nBuilding\n");
        console.log("Possible args: --debug --js --css --wasm --dist --graph\n");

        if (COMPILE_ALL || DO_WASM) await buildWasm(DEBUG_MODE);
        if (COMPILE_ALL || DO_JS) buildJs(DEBUG_MODE);
        if (COMPILE_ALL || DO_CSS) buildCss(DEBUG_MODE);
        if (COMPILE_ALL || DO_DIST) await buildDist(DEBUG_MODE);
        if (COMPILE_ALL || DO_GRAPH) await buildGraph(DEBUG_MODE);

        console.log("\nBuild Finished\n");
    })();
}
