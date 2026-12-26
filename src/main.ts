import '@fontsource/gfs-neohellenic/700.css'; import '@fontsource/gfs-neohellenic/700-italic.css'; import '@fontsource/victor-mono/latin-600-italic.css';
import './ui/style.css';
import './ui/battle.css';
import { Game } from './ui/game';
const game = new Game();
Object.assign(window, { game, view: game.view });
