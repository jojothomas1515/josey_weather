/* personal-information
Source: https://www.svgrepo.com/svg/547510/personal-information/
License: SVG Repo License — https://www.svgrepo.com/page/licensing/#SVG%20Repo */

// import {useId} from "react";

export function ProfileIcon({className, onClick}: { className: string, onClick: (event: any) => void | Promise<void> }) {
    // const id = useId();
    return (<svg xmlns={"http://www.w3.org/2000/svg"} className={className} onClick={onClick} style={{
        "verticalAlign": "middle",
        "fill": "currentcolor",
        "overflowX": "hidden",
        "overflowY": "hidden"
    }} version={"1.1"} viewBox={"0 0 1024 1024"} width={"1em"} height={"1em"} aria-hidden={"true"}
                 focusable={"false"} >
        <path
            d={"M727.9104 346.368A268.3392 268.3392 0 1 0 325.2736 578.56a371.7632 371.7632 0 0 0-237.0048 346.0096 30.72 30.72 0 0 0 61.44 0 310.2208 310.2208 0 0 1 309.8624-309.8624 268.5952 268.5952 0 0 0 268.3392-268.3392z m-268.3392 206.848a206.848 206.848 0 1 1 206.8992-206.848 207.0528 207.0528 0 0 1-206.8992 206.848zM905.0112 892.0576h-284.6208a30.72 30.72 0 1 0 0 61.44h284.6208a30.72 30.72 0 0 0 0-61.44zM905.0112 740.5056h-220.16a30.72 30.72 0 1 0 0 61.44h220.16a30.72 30.72 0 0 0 0-61.44zM713.4208 632.7808a30.72 30.72 0 0 0 30.72 30.72h160.8704a30.72 30.72 0 0 0 0-61.44h-160.8704a30.72 30.72 0 0 0-30.72 30.72z"}
            fill={"#555555"}/>
    </svg>);
}
