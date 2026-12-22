import '@fontsource/marcellus'; import '@fontsource/alegreya-sans/400.css'; import '@fontsource/alegreya-sans/500.css'; import '@fontsource/alegreya-sans/700.css'; import '@fontsource/jetbrains-mono/400.css';
import './ui/style.css';
import { Game } from './ui/game';
const game = new Game();
Object.assign(window, { game, view: game.view });
