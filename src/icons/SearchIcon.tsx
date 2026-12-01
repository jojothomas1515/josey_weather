/* Search by Luka Marr
Source: https://www.svgrepo.com/svg/522443/search/
License: CC Attribution — https://www.svgrepo.com/page/licensing/#CC%20Attribution
Author/source link: https://www.figma.com/@lukamarr
 Uploaded to: SVG Repo, www.svgrepo.com, Generator: SVG Repo Mixer Tools  */
import {useId} from "react";

export  function SearchIcon({className, onClick}: { className?: string, onClick?: () => void }) {
    const id = useId();
    return (<svg xmlns={"http://www.w3.org/2000/svg"} className={className} width={"1em"} height={"1em"}
                 onClick={onClick}
                 viewBox={"0 0 24 24"} fill={"none"} aria-hidden={"true"} focusable={"false"}>
        <g clipPath={("url(#") + (id + "-1") + (")")}>
            <rect width={"24"} height={"24"} fill={"white"}/>
            <circle cx={"10.5"} cy={"10.5"} r={"6.5"} stroke={"#000000"} strokeLinejoin={"round"}/>
            <path
                d={"M19.6464 20.3536C19.8417 20.5488 20.1583 20.5488 20.3536 20.3536C20.5488 20.1583 20.5488 19.8417 20.3536 19.6464L19.6464 20.3536ZM20.3536 19.6464L15.3536 14.6464L14.6464 15.3536L19.6464 20.3536L20.3536 19.6464Z"}
                fill={"#000000"}/>
        </g>
        <defs>
            <clipPath id={(id + "-1")}>
                <rect width={"24"} height={"24"} fill={"transparent"}/>
            </clipPath>
        </defs>
    </svg>);
}
