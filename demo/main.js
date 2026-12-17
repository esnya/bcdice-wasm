import { createBCDice } from "bcdice-wasm";
import { mountDemo } from "./ui.js";

mountDemo({ createEngine: () => createBCDice({assetBaseURL: new URL("./assets/", document.baseURI)}) });
