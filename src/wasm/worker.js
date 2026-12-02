const messageQueue = [];
self.onmessage = (e) => messageQueue.push(e);

const counterToSrc = new Map();

Module['onRuntimeInitialized'] = () => {
    const decode = TextDecoder.prototype.decode.bind(new TextDecoder('utf-8'));
    const readStringFromMemory = (ptr) => ptr ? decode(new Uint8Array(HEAPU8.buffer, HEAPU32[ptr / 4], HEAPU32[(ptr / 4) + 1])) : "";

    const stringReturn = (func) => (...args) => readStringFromMemory(func(...args));

    let counter = 0;

    const srcMap = new Map();

    const api = {
        create_buffer: Module["_create_buffer"],
        setCurrent_: (src) => Module["_setCurrent"](srcMap.get(src)),
        addImage_: (src, buf, width, height) => {
            counterToSrc.set(++counter, src);
            const ptr = Module["_addImage"](buf, width, height, counter);
            srcMap.set(src, ptr);
        },
        removeImage_: (src) => {
            const ptr = srcMap.get(src);
            Module["_removeImage"](ptr);
            srcMap.delete(src);
        },
        historyStatus: Module["_historyStatus"],
        trace_: stringReturn(Module["_trace"]),
        offsetTrace: stringReturn(Module["_offsetTrace"]),
        point: stringReturn(Module["_point"]),
        undo: stringReturn(Module["_undo"]),
        redo: stringReturn(Module["_redo"]),
        erase: stringReturn(Module["_eraseRegion"]),
        smooth: stringReturn(Module["_smoothTrace"]),
        clear: Module["_clear"],
        auto: stringReturn(Module["_autoTrace"]),
        allocCustomCompensation: Module["_allocCustomCompensation"],
        export: stringReturn(Module["_exportTrace"]),
        snap: Module["_snap"],
        pixelColour: Module["_getPixelColour"],
        currentPath: stringReturn(Module["_getCurrentPath"]),
    }

    const defaultTraceResponse = (data, response) => {
        data["svg"] = response;
        return data;
    }

    const typeMap = {
        /** @export */ setCurrent: ({src}) => api.setCurrent_(src),
        /** @export */ removeImage: ({src}) => api.removeImage_(src),
        /** @export */ setData: ({src, type, width, height, data, image_id}) => {
            const w = parseInt(width, 10);
            const h = parseInt(height, 10);
            if (!w || !h || w < 3 || h < 3 || !data) {
                return {
                    /** @export */ src,
                    /** @export */ type,
                    /** @export */ image_id,
                    /** @export */ error: "Invalid image dimensions",
                };
            }
            const p = api.create_buffer(w, h);
            if (!p) {
                return {
                    /** @export */ src,
                    /** @export */ type,
                    /** @export */ image_id,
                    /** @export */ error: "Failed to allocate image buffer",
                };
            }
            HEAPU8.set(data, p);
            api.addImage_(src, p, w, h);
            return {
                /** @export */ src,
                /** @export */ type,
                /** @export */ image_id,
            };
        },
        /** @export */ needsInverse: (data) => {
            data["inverse"] = api.needsInverse_(data["src"]);
            return data;
        },
        /** @export */ getHistoryStatus: (data) => {
            const value = api.historyStatus();
            data["undo"] = Boolean((value & 2) >> 1);
            data["redo"] = Boolean(value & 1);
            return data;
        },

        /** @export */ clearTrace: (data) => defaultTraceResponse(data, api.clear()),
        /** @export */ undoTrace: (data) => defaultTraceResponse(data, api.undo()),
        /** @export */ redoTrace: (data) => defaultTraceResponse(data, api.redo()),
        /** @export */ eraseRegion: (data) => defaultTraceResponse(data, api.erase(parseInt(data["begin"], 10), parseInt(data["end"], 10))),
        /** @export */ smoothTrace: (data) => defaultTraceResponse(data, api.smooth()),

        /** @export */ exportTrace: (data) => {
            const customTarget = data["customCompensation"];
            if (customTarget && customTarget.length >= 2) {
                const pointCount = Math.floor(customTarget.length / 2);
                const ptr = api.allocCustomCompensation(pointCount);
                if (ptr) {
                    new Float64Array(HEAPU8.buffer, ptr, pointCount * 2).set(customTarget.subarray ? customTarget.subarray(0, pointCount * 2) : customTarget.slice(0, pointCount * 2));
                }
            } else {
                api.allocCustomCompensation(0);
            }
            const tilt = parseFloat(data["compensationTilt"]);
            data["export"] = api.export(
                parseInt(data["PPO"], 10),
                data["delim"] === "tab" ? 1 : 0,
                parseInt(data["inputCompensation"], 10),
                Number.isFinite(tilt) ? tilt : 0,
                parseFloat(data["lowFR"]),
                parseFloat(data["highFR"]),
                parseFloat(data["SPL"]["top"]),
                parseFloat(data["SPL"]["topPixel"]),
                parseFloat(data["SPL"]["bottom"]),
                parseFloat(data["SPL"]["bottomPixel"]),
                parseFloat(data["FR"]["top"]),
                parseFloat(data["FR"]["topPixel"]),
                parseFloat(data["FR"]["bottom"]),
                parseFloat(data["FR"]["bottomPixel"])
            );
            return data;
        },

        /** @export */ addPoint: (data) => defaultTraceResponse(data, api.point(parseInt(data["x"], 10), parseInt(data["y"], 10))),
        /** @export */ autoTrace: (data) => defaultTraceResponse(data, api.auto(data["colourTolerance"])),
        /** @export */ trace: (data) => defaultTraceResponse(data, api.trace_(parseInt(data["x"], 10), parseInt(data["y"], 10), data["colourTolerance"], data["traceAlgorithm"])),
        /** @export */ offsetTrace: (data) => defaultTraceResponse(data, api.offsetTrace(parseInt(data["direction"], 10), parseInt(data["magnitude"], 10))),

        /** @export */ snapLine: (data) => {
            data["line"]["position"] = api.snap(parseInt(data["line"]["position"], 10), data["line"]["direction"] === "x" ? 1 : 0, parseInt(data["direction"], 10));
            return data;
        },

        /** @export */ getPixelColour: (data) => {
            const value = api.pixelColour(parseInt(data["x"], 10), parseInt(data["y"], 10));
            data["pixelColour"] = `${value >> 16}, ${(value >> 8) & 255}, ${value & 255}`;
            return data;
        },
        /** @export */ getCurrentPath: (data) => defaultTraceResponse(data, api.currentPath())
    }

    const messageListener = ({data}) => {
        let r;
        try {
            r = typeMap[data["type"]](data);
        } catch (err) {
            console.error(err["message"]);
            r = {
                /** @export */ type: 'error',
                /** @export */ message: 'Out of memory, please refresh the site. (You must have loaded a LOT of images at once)'
            }
        }
        if (r) postMessage(r);
    }

    self.onmessage = messageListener;
    for (const e of messageQueue) messageListener(e);
    messageQueue.length = 0;
};

function onImageInverseReady(counter, inverse) {
    const src = counterToSrc.get(counter);
    if (!src) return;
    counterToSrc.delete(counter);

    postMessage({
        /** @export */ type: 'needsInverse',
        /** @export */ src,
        /** @export */ inverse
    });
}
