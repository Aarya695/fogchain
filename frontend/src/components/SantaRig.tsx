import type { Mood } from "../mission";

// All joints and pivots are in the 320 x 426 stage's coordinate space.
export function SantaRig({ mood }: { mood: Mood }) {
  const worry = mood === "concerned" || mood === "failed";
  return (
    <svg viewBox="0 0 320 426" className="rig" aria-hidden="true">
      <defs>
        {(
          [
            ["velvet", "#ff5646", "#c51625", "#6e0e28"],
            ["ermine", "#fffefa", "#fff2dd", "#9eb8d5"],
            ["peach", "#ffe7b9", "#ffb384", "#cd5a48"],
            ["leather", "#92573b", "#522a21", "#201425"],
            ["glove", "#477389", "#234057", "#0b1e35"],
            ["blush", "#ffb573", "#ff7357", "#b83937"],
            ["brass", "#fff3a4", "#f9b447", "#96511e"],
          ] as const
        ).map(([id, a, b, c]) => (
          <radialGradient key={id} id={id} cx=".62" cy=".28" r=".77">
            <stop stopColor={a} />
            <stop offset=".57" stopColor={b} />
            <stop offset="1" stopColor={c} />
          </radialGradient>
        ))}
        <g id="hand">
          <path
            fill="url(#glove)"
            d="M-13 0Q-25-39-9-43Q9-50 13-28C25-45 33-28 12-10L10 0Z"
          />
          <path
            d="M-11-40q16-6 19 6"
            stroke="#7694a8"
            fill="none"
            strokeWidth="2"
          />
          <rect
            x="-19"
            y="-10"
            width="38"
            height="21"
            rx="9"
            fill="url(#ermine)"
          />
        </g>
      </defs>

      {[-1, 1].map((side, i) => (
        <g key={side} transform={"translate(" + (148 + side * 46) + " 294)"}>
          <g className={"leg leg-" + i}>
            <path fill="url(#velvet)" d="M-25 -5Q0 -14 24 -2L19 77H-24Z" />
            <g className="boot">
              <path
                d="M-23 64L21 64L22 94C48 82 57 102 56 116Q48 128-24 124Q-33 122-23 95Z"
                fill="url(#leather)"
              />
              <path
                d="M-26 115Q6 119 56 111V121Q49 130-26 126Z"
                fill="#120e20"
              />
              <rect
                x="-32"
                y="55"
                width="62"
                height="29"
                rx="9"
                fill="url(#leather)"
              />
              <path
                d="M-23 60H18M29 99Q42 94 47 102"
                fill="none"
                stroke="#c07b55"
                strokeWidth="4"
                strokeLinecap="round"
              />
            </g>
          </g>
        </g>
      ))}
      <g className="breath">
        <path
          d="M53 271Q35 306 55 324Q142 355 236 322Q252 314 239 268Z"
          fill="url(#velvet)"
        />
        <path
          d="M51 312Q137 343 237 311"
          fill="none"
          stroke="url(#ermine)"
          strokeWidth="25"
          strokeLinecap="round"
        />
        <path d="M50 299Q45 173 127 164Q222 151 242 299" fill="url(#velvet)" />
        <path
          d="M184 198Q203 250 198 299"
          stroke="#fff1d8"
          fill="none"
          strokeWidth="24"
        />
        <path d="M49 264Q128 286 240 260L244 296H46" fill="url(#glove)" />
        <rect
          x="168"
          y="263"
          width="47"
          height="33"
          rx="6"
          stroke="url(#brass)"
          strokeWidth="7"
          fill="#2a2332"
          transform="rotate(-6 191 279)"
        />
        <g className="sleeve">
          <path
            d="M188 178Q205 162 229 191Q251 214 268 190L292 219Q255 272 197 233Z"
            fill="url(#velvet)"
          />
          <g className="wrist">
            {mood === "explaining" ? (
              <g transform="translate(266 209) rotate(29)">
                <path
                  d="M-14 0Q-26-32-8-33Q-7-60 2-61Q11-64 7-31Q21-44 20-29Q23-18 12 0Z"
                  fill="url(#glove)"
                />
                <rect
                  x="-19"
                  y="-10"
                  width="39"
                  height="22"
                  rx="8"
                  fill="url(#ermine)"
                />
              </g>
            ) : (
              <use href="#hand" transform="translate(268 206) rotate(32)" />
            )}
          </g>
        </g>
        <g className="head">
          <path
            d="M84 124C42 65 60 23 124 15C195 1 231 61 222 101Z"
            fill="url(#velvet)"
          />
          <path
            d="M66 67Q86 14 142 21Q116 30 98 58Q75 49 66 67"
            fill="#ff8f68"
            opacity=".38"
          />
          <path d="M72 66Q97 47 105 33Q96 73 118 87" fill="#a10c24" />
          <g className="tassel">
            <path d="M119 17Q50 14 42 99Q56 81 96 72Z" fill="url(#velvet)" />
            <circle cx="45" cy="98" r="23" fill="url(#ermine)" />
            <circle cx="41" cy="88" r="8" fill="#fff9ed" />
          </g>
          <path
            d="M105 84Q59 83 72 126Q51 145 76 173Q71 208 106 216Q111 240 145 236Q165 254 199 243Q180 239 201 228Q228 224 225 198Q258 181 236 151Q254 123 221 94Z"
            fill="url(#ermine)"
          />
          <ellipse cx="167" cy="129" rx="70" ry="57" fill="url(#peach)" />
          <circle cx="104" cy="138" r="18" fill="url(#peach)" />
          <path
            d="M106 98Q120 103 111 132Q105 162 143 160L127 191Q84 167 90 146Q85 121 106 98"
            fill="url(#ermine)"
          />
          <path
            d="M104 157Q139 173 165 155Q199 150 235 143Q248 178 223 193Q227 213 190 219Q158 244 122 207Q94 201 104 157"
            fill="url(#ermine)"
          />
          <path
            d="M119 190Q136 211 148 199Q139 223 181 224Q143 237 123 209Q97 204 93 185Q112 198 119 190"
            fill="#fffef3"
          />
          <path
            d="M83 111C61 111 61 77 85 75Q93 58 113 64Q133 49 149 57Q166 46 183 57Q206 49 217 66Q244 70 232 98Q227 104 216 101Q165 84 83 111"
            fill="url(#ermine)"
          />
          <path
            d="M82 89Q156 51 222 79"
            stroke="#fffdf4"
            strokeWidth="9"
            fill="none"
            strokeLinecap="round"
          />
          <ellipse
            cx="135"
            cy="143"
            rx="18"
            ry="11"
            fill="#fc6456"
            opacity=".49"
          />
          <ellipse
            cx="219"
            cy="137"
            rx="14"
            ry="11"
            fill="#fc6456"
            opacity=".55"
          />
          {[150, 207].map((x, i) => (
            <g key={x} transform={"translate(" + x + " " + (124 - i * 4) + ")"}>
              <g className="blink">
                <ellipse rx="9" ry="11" fill="#fff6e1" />
                <ellipse
                  cx={mood === "explaining" ? 5 : 2}
                  cy={mood === "thinking" ? 4 : 0}
                  rx="6"
                  ry="9"
                  fill="#302437"
                />
                <circle cx="4" cy="-4" r="2.5" fill="white" />
              </g>
              <path
                className="brow"
                transform={
                  "rotate(" +
                  (i ? -1 : 1) * (worry ? -22 : mood === "thinking" ? 14 : 0) +
                  ")"
                }
                fill="url(#ermine)"
                d="M-20-12Q-17-29 3-24Q20-24 15-13Q13-9 2-14Q-7-18-20-12"
              />
            </g>
          ))}
          <g fill="#fffbdf22" stroke="#b6702c" strokeWidth="3">
            <ellipse cx="149" cy="132" rx="22" ry="17" />
            <ellipse cx="210" cy="128" rx="20" ry="17" />
            <path d="M125 131L108 124M170 131L193 130" />
          </g>
          <path
            d="M132 130Q140 109 163 122M195 121Q203 106 224 118"
            stroke="#fff5c8"
            strokeWidth="3"
            fill="none"
          />
          <path
            fill="#762238"
            d={
              worry
                ? "M161 182Q180 163 199 180Q182 175 161 182"
                : "M155 165Q180 176 204 162Q183 203 155 165"
            }
          />
          <ellipse
            className="lips"
            cx="180"
            cy="177"
            rx="10"
            ry="1"
            fill="#a93546"
          />
          <g className="whiskers">
            <path
              d="M180 151C164 129 141 166 111 146Q123 183 156 175L148 180Q169 181 180 163Q204 187 236 154Q219 158 202 147Q190 140 180 151"
              fill="url(#ermine)"
            />
            <path
              d="M127 157Q143 162 170 149Q146 172 127 157M191 148Q211 159 222 158Q211 169 191 148"
              fill="white"
            />
          </g>
          <ellipse cx="181" cy="144" rx="22" ry="15" fill="url(#blush)" />
          <ellipse cx="186" cy="137" rx="6" ry="3" fill="#ffe5bc" />
        </g>
        <g className="elbow">
          <path
            d="M86 178C23 158 0 277 76 277Q95 277 107 247L76 231Q97 210 86 178"
            fill="url(#velvet)"
          />
          <use href="#hand" transform="translate(83 248) rotate(42)" />
        </g>
        {mood === "thinking" && (
          <g className="clipboard" transform="rotate(-10 192 247)">
            <rect
              x="120"
              y="208"
              width="141"
              height="90"
              rx="9"
              fill="#693826"
              stroke="#f9bd60"
              strokeWidth="5"
            />
            <rect x="130" y="217" width="121" height="77" fill="#ffedbe" />
            <path
              d="M145 235h16m12 0h51m-79 17h16m12 0h59m-87 17h16m12 0h40"
              stroke="#297177"
              strokeWidth="5"
            />
            <rect
              x="165"
              y="200"
              width="53"
              height="19"
              rx="7"
              fill="url(#brass)"
            />
          </g>
        )}
      </g>
    </svg>
  );
}
